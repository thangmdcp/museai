//! Product evidence and persistent cast contracts for creative v3.
use crate::{creative::CreativePlan, store::text};
use anyhow::{bail, Context, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

pub fn image_hash(image: &Value) -> String {
    format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&image["b64"]).expect("JSON"))
    )
}

// Normalize common technical quantities without matching ordinary words or times.
pub fn quantities(raw: &str) -> BTreeSet<String> {
    let normalized = raw.to_lowercase();
    let words: Vec<_> = normalized
        .split(|c: char| !c.is_alphanumeric() && c != '.' && c != ',')
        .filter(|s| !s.is_empty())
        .collect();
    let units = [
        "w", "kw", "v", "mah", "ah", "cm", "mm", "m", "kg", "g", "ml", "l", "hz", "gb", "h", "giờ",
        "tiếng", "lít", "mét", "inch", "lux", "lm",
    ];
    let mut result = BTreeSet::new();
    for (index, word) in words.iter().enumerate() {
        let word = word.trim_matches(['.', ',']);
        if word.starts_with("ip") && word[2..].chars().all(|c| c.is_ascii_digit()) && word.len() > 2
        {
            result.insert(word.to_string());
            continue;
        }
        let n = word
            .chars()
            .take_while(|c| c.is_ascii_digit() || *c == '.' || *c == ',')
            .count();
        if n == 0 {
            continue;
        }
        let unit = if n == word.len() {
            words
                .get(index + 1)
                .copied()
                .unwrap_or("")
                .trim_matches(['.', ','])
        } else {
            &word[n..]
        };
        if units.contains(&unit) {
            result.insert(format!("{}{}", word[..n].replace(',', "."), unit));
        }
    }
    result
}

fn strings(v: &Value, max: usize) -> Result<Vec<String>> {
    v.as_array()
        .filter(|a| a.len() <= max)
        .context("Thiếu danh sách khóa sản phẩm")?
        .iter()
        .map(|s| {
            s.as_str()
                .filter(|s| !s.trim().is_empty() && s.chars().count() <= 240)
                .map(str::to_string)
                .context("Chi tiết khóa sản phẩm không hợp lệ")
        })
        .collect()
}

/// Consume the same visual analysis call as the script writer; no extra AI call.
pub fn lock_product(p: &Value, analysis: &Value, plan: &mut CreativePlan) -> Result<()> {
    let lock = &analysis["productLock"];
    let images: Vec<_> = p["referenceImages"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| r["role"] == "product")
        .collect();
    let mut ids = strings(&lock["imageIds"], 8)?;
    let anchor = text(lock, "anchorImageId", "");
    let variant = text(lock, "variantLabel", "").trim();
    if variant.chars().count() > 80 {
        bail!("Nhãn biến thể quá dài");
    }
    if (lock["needsSelection"] == true && variant.is_empty()) || ids.is_empty() {
        bail!(
            "Cần chọn lại ảnh sản phẩm: {}",
            text(lock, "reason", "Chưa xác định được một mẫu duy nhất")
        );
    }
    if !ids.iter().any(|id| id == anchor) {
        bail!("Ảnh mẫu chuẩn không thuộc ảnh đã chọn");
    }
    if !variant.is_empty() {
        ids.retain(|id| id == anchor);
    }
    ids.sort_by_key(|id| id != anchor);
    let mut hashes = vec![];
    let mut chosen = vec![];
    let mut seen = BTreeSet::new();
    for id in &ids {
        let index = id
            .strip_prefix('p')
            .and_then(|s| s.parse::<usize>().ok())
            .context("Mã ảnh sản phẩm không hợp lệ")?;
        let image = images
            .get(index)
            .context("AI chọn ảnh sản phẩm không tồn tại")?;
        let hash = image_hash(image);
        if seen.insert(hash.clone()) {
            chosen.push(id.clone());
            hashes.push(hash);
        }
    }
    let appearance = text(lock, "appearance", "").trim();
    if appearance.is_empty() || appearance.chars().count() > 300 {
        bail!("Thiếu mô tả nhận diện mẫu sản phẩm");
    }
    let selected_quantities = quantities(variant);
    if !variant.is_empty() {
        plan.facts
            .push(format!("Phiên bản theo ảnh {anchor}: {variant}"));
    }
    let mut omitted = strings(&lock["omittedClaims"], 24)?;
    omitted.retain(|claim| {
        let q = quantities(claim);
        q.is_empty() || !q.is_subset(&selected_quantities)
    });
    // Multiple values of a technical dimension are not a selected SKU.
    let source = format!(
        "{} {} {} {}",
        plan.title,
        p["creativeInput"]["description"],
        p["creativeInput"]["attributes"],
        analysis["visualObservations"]
    );
    let mut groups: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for q in quantities(&source) {
        let unit = if q.starts_with("ip") {
            "ip".to_string()
        } else {
            q.chars()
                .skip_while(|c| c.is_ascii_digit() || *c == '.')
                .collect()
        };
        groups.entry(unit).or_default().insert(q);
    }
    for values in groups.values().filter(|v| v.len() > 1) {
        omitted.extend(
            values
                .iter()
                .filter(|q| !selected_quantities.contains(*q))
                .cloned(),
        );
    }
    omitted.sort();
    omitted.dedup();
    plan.product_lock = json!({"name":format!("{}{}",text(analysis,"productType","Sản phẩm"),if variant.is_empty(){String::new()}else{format!(" {variant}")}),"variantLabel":variant,"anchorImageId":anchor,"imageIds":chosen,"imageHashes":hashes,"appearance":appearance,"omittedClaims":omitted});
    // Remove whole generated sentences containing disputed or unsupported claims.
    let evidence: BTreeSet<_> = plan.facts.iter().flat_map(|s| quantities(s)).collect();
    let disputed: BTreeSet<_> = omitted.iter().flat_map(|s| quantities(s)).collect();
    let invalid = |s: &str| {
        let q = quantities(s);
        q.iter()
            .any(|q| disputed.contains(q) || !evidence.contains(q))
            || omitted
                .iter()
                .any(|term| s.to_lowercase().contains(&term.to_lowercase()))
    };
    plan.facts.retain(|s| !invalid(s));
    let sanitize = |s: &str| {
        let mut kept = String::new();
        let mut start = 0;
        for (at, c) in s.char_indices() {
            let end = at + c.len_utf8();
            if ['!', '?', ';', '\n'].contains(&c)
                || (c == '.' && !s[end..].starts_with(|c: char| c.is_ascii_digit()))
            {
                if !invalid(&s[start..end]) {
                    kept.push_str(&s[start..end]);
                }
                start = end;
            }
        }
        if !invalid(&s[start..]) {
            kept.push_str(&s[start..]);
        }
        kept.trim().to_string()
    };
    for field in [
        &mut plan.hook,
        &mut plan.main_line,
        &mut plan.supporting_line,
        &mut plan.cta,
        &mut plan.demo,
    ] {
        *field = sanitize(field);
    }
    for hook in &mut plan.hooks {
        *hook = sanitize(hook);
    }
    for beat in &mut plan.beats {
        beat["action"] = json!(sanitize(text(beat, "action", "")));
    }
    plan.scene = sanitize(&plan.scene);
    plan.product_lock["name"] = json!(sanitize(text(&plan.product_lock, "name", "")));
    plan.product_lock["appearance"] = json!(sanitize(appearance));
    // User-authored text is never silently discarded.
    let user = format!(
        "{} {}",
        text(&p["creativeInput"], "notes", ""),
        p["creativeInput"]["edits"]
    );
    if invalid(&user) {
        bail!("Nội dung tự viết có thông số chưa xác minh hoặc mâu thuẫn; bỏ thông số đó trước khi tạo video");
    }
    if plan.hook.is_empty()
        || plan.demo.is_empty()
        || plan.cta.is_empty()
        || plan.scene.is_empty()
        || plan.beats.iter().any(|b| text(b, "action", "").is_empty())
        || text(&plan.product_lock, "name", "").is_empty()
        || text(&plan.product_lock, "appearance", "").is_empty()
    {
        bail!("Viết lại lời và thao tác chỉ dùng đặc điểm quan sát được; không dùng thông số mâu thuẫn");
    }
    Ok(())
}

pub fn lock_cast(plan: &mut CreativePlan) {
    let work = ["kho", "xưởng", "workshop", "factory"]
        .iter()
        .any(|s| plan.scene.to_lowercase().contains(s));
    let colors = [
        "xanh navy",
        "be",
        "xám",
        "xanh rêu",
        "nâu",
        "trắng",
        "đen",
        "xanh nhạt",
    ];
    for (index, role) in plan.roles.iter_mut().enumerate() {
        role["appearance"] = json!(if role["kind"] == "reference" {
            format!(
                "mặt/tóc KOL{}",
                role["referenceIndex"].as_u64().unwrap_or(0) + 1
            )
        } else if plan.version >= 4 {
            format!(
                "{} trưởng thành, tóc {}",
                if index % 2 == 0 { "nam" } else { "nữ" },
                if index % 2 == 0 {
                    "ngắn"
                } else {
                    "buộc gọn"
                }
            )
        } else {
            format!(
                "người {}, tóc {}",
                index + 1,
                if index % 2 == 0 {
                    "ngắn"
                } else {
                    "buộc gọn"
                }
            )
        });
        role["wardrobe"] = json!(format!(
            "áo {} dài tay {}, quần đen",
            if work { "bảo hộ" } else { "sơ mi" },
            colors[index % colors.len()]
        ));
        role["voice"] = json!(if index == 0 {
            "giọng dẫn"
        } else if index == 1 {
            "giọng đáp"
        } else {
            "im lặng"
        });
    }
}

/// Upgrade early v3 generic clothing without another model call or changing colors.
pub fn concrete_wardrobe(plan: &mut CreativePlan) {
    if plan.version < 3 {
        return;
    }
    for role in &mut plan.roles {
        let old = text(role, "wardrobe", "");
        let upgraded = if let Some(color) = old.strip_prefix("áo trơn ") {
            format!("áo sơ mi dài tay {color}")
        } else if old.starts_with("áo bảo hộ ") && !old.contains("dài tay") {
            old.replacen("áo bảo hộ ", "áo bảo hộ dài tay ", 1)
        } else {
            old.to_string()
        };
        role["wardrobe"] = json!(upgraded);
    }
}

pub fn output_title(payload: &Value, provider_title: &str) -> String {
    if payload["creativePlan"]["version"]
        .as_u64()
        .is_some_and(|v| v >= 3)
    {
        text(&payload["creativePlan"]["productLock"], "name", "Sản phẩm").to_string()
    } else {
        provider_title.to_string()
    }
}

pub fn validate(plan: &CreativePlan) -> Result<()> {
    if plan.version < 3 {
        return Ok(());
    }
    if text(&plan.product_lock, "name", "").is_empty()
        || text(&plan.product_lock, "appearance", "").is_empty()
        || strings(&plan.product_lock["imageHashes"], 8)?.is_empty()
    {
        bail!("Thiếu khóa mẫu sản phẩm; viết lại kịch bản bằng AI");
    }
    let omitted = strings(&plan.product_lock["omittedClaims"], 24)?;
    let allowed: BTreeSet<_> = plan.facts.iter().flat_map(|s| quantities(s)).collect();
    let forbidden: BTreeSet<_> = omitted.iter().flat_map(|s| quantities(s)).collect();
    let fields = format!(
        "{} {} {} {} {} {} {} {} {} {}",
        plan.hook,
        plan.demo,
        plan.main_line,
        plan.supporting_line,
        plan.cta,
        plan.notes,
        plan.scene,
        json!(plan.beats),
        plan.product_lock["name"],
        plan.product_lock["appearance"]
    );
    if quantities(&fields)
        .iter()
        .any(|q| forbidden.contains(q) || !allowed.contains(q))
        || omitted
            .iter()
            .any(|s| fields.to_lowercase().contains(&s.to_lowercase()))
        || plan
            .facts
            .iter()
            .any(|s| quantities(s).iter().any(|q| forbidden.contains(q)))
    {
        bail!("Kịch bản còn thông số chưa xác minh hoặc đã bị loại; kiểm tra lời thoại, cảnh và ghi chú");
    }
    if !plan.pov {
        let expected = plan.reference_cast.max(1) + plan.supporting_cast;
        let ids: BTreeSet<_> = plan.roles.iter().map(|r| text(r, "id", "")).collect();
        if plan.roles.len() != expected
            || ids.len() != expected
            || plan
                .roles
                .iter()
                .filter(|r| r["kind"] == "reference")
                .count()
                != plan.reference_cast
        {
            bail!("Phân vai không khớp số KOL và bạn diễn");
        }
    }
    if !plan.pov
        && plan
            .roles
            .iter()
            .any(|r| text(r, "appearance", "").is_empty() || text(r, "wardrobe", "").is_empty())
    {
        bail!("Thiếu khóa ngoại hình/trang phục nhân vật");
    }
    Ok(())
}

pub fn render_references(p: &mut Value, plan: &CreativePlan) -> Result<()> {
    if plan.version < 3 {
        return Ok(());
    }
    let hashes = strings(&plan.product_lock["imageHashes"], 8)?;
    let mut refs = vec![];
    let mut products = BTreeSet::new();
    let mut kol = 0;
    for mut image in p["referenceImages"]
        .as_array()
        .context("Thiếu ảnh")?
        .clone()
    {
        let ext = text(&image, "mime", "image/png")
            .split('/')
            .next_back()
            .unwrap_or("png")
            .to_string();
        if image["role"] == "character" {
            kol += 1;
            image["name"] = json!(format!("kol_{kol}.{ext}"));
            refs.push(image);
        } else if image["role"] == "product" {
            let hash = image_hash(&image);
            if let Some(index) = hashes.iter().position(|h| h == &hash) {
                if products.insert(hash) {
                    image["name"] = json!(format!(
                        "product_{}.{ext}",
                        plan.product_lock["imageIds"][index]
                            .as_str()
                            .unwrap_or("p0")
                    ));
                    refs.push(image);
                }
            }
        }
    }
    if products.len() != hashes.iter().collect::<BTreeSet<_>>().len() {
        bail!("Ảnh mẫu đã thay đổi; viết lại kịch bản trước khi tạo");
    }
    p["referenceImages"] = json!(refs);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> (Value, CreativePlan, Value) {
        let input = json!({"title":"Đèn pha 100W 200W 300W","duration":"30s","presetId":"day_in_life","referenceCast":1,"niche":"home_appliances","attributes":[{"name":"Công suất","value":"100W"}],"description":"Đèn năng lượng mặt trời"});
        let p = json!({"creativeInput":input,"referenceImages":[{"role":"character","b64":"kol","mime":"image/png"},{"role":"product","b64":"black-light","mime":"image/png"},{"role":"product","b64":"other-sku","mime":"image/png"}]});
        let mut plan = crate::creative::plan(&input).unwrap();
        plan.version = 3;
        plan.hook = "Sân tối thế này, thử bật đèn nhé!".into();
        plan.main_line = "Công suất 100 W rất sáng. Nhìn ánh sáng trên sân nhé.".into();
        plan.cta = "Xem mẫu hợp sân nhà nhé.".into();
        plan.facts = vec!["Công suất: 100W".into()];
        let analysis = json!({"productType":"Đèn pha năng lượng mặt trời","visualObservations":["nhãn 500W/IP68"],"productLock":{"anchorImageId":"p0","imageIds":["p0"],"appearance":"đèn chữ nhật đen, tấm pin rời","omittedClaims":["100W","500W","IP67","IP68"],"needsSelection":false}});
        (p, plan, analysis)
    }
    #[test]
    fn inconsistent_sku_is_removed_and_all_kols_survive_filtering() {
        let (mut p, mut plan, analysis) = fixture();
        lock_product(&p, &analysis, &mut plan).unwrap();
        lock_cast(&mut plan);
        let plan = crate::creative::recompile(plan).unwrap();
        assert!(plan.facts.is_empty());
        assert!(plan.main_line.contains("ánh sáng"));
        assert!(quantities(&plan.prompt).is_disjoint(&quantities("100W 200W 300W 500W IP67 IP68")));
        render_references(&mut p, &plan).unwrap();
        assert_eq!(p["referenceImages"].as_array().unwrap().len(), 2);
        assert_eq!(p["referenceImages"][0]["b64"], "kol");
        assert_eq!(p["referenceImages"][1]["name"], "product_p0.png");
        p["referenceImages"][1]["b64"] = json!("changed");
        assert!(render_references(&mut p, &plan).is_err());
    }
    #[test]
    fn multi_variant_listing_selects_one_label_instead_of_blocking() {
        let (mut p, mut plan, mut analysis) = fixture();
        analysis["productLock"]["variantLabel"] = json!("500W");
        analysis["productLock"]["needsSelection"] = json!(true);
        analysis["productLock"]["imageIds"] = json!(["p0", "p1"]);
        lock_product(&p, &analysis, &mut plan).unwrap();
        lock_cast(&mut plan);
        plan.version = 4;
        plan.character_mode = "reference".into();
        plan.hook = "500W chưa chắc hơn!".into();
        plan.supporting_line = "Bật thử mới biết!".into();
        let plan = crate::creative::recompile(plan).unwrap();
        assert!(plan.prompt.contains("năm trăm oát chưa chắc hơn!"));
        assert!(plan.narration.starts_with("năm trăm oát"));
        assert!(plan
            .prompt
            .contains("Đọc nguyên văn lời thoại đã viết bằng chữ"));
        assert!(text(&plan.product_lock, "name", "").contains("500W"));
        assert!(plan.facts.iter().any(|f| f.contains("500W")));
        assert!(!plan.product_lock["omittedClaims"]
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v.as_str().unwrap().eq_ignore_ascii_case("500W")));
        render_references(&mut p, &plan).unwrap();
        assert_eq!(
            p["referenceImages"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|r| r["role"] == "product")
                .count(),
            1
        );
        assert!(!plan.prompt.to_lowercase().contains("100w"));
    }
    #[test]
    fn ambiguous_product_and_unknown_image_stop_before_render() {
        let (p, mut plan, mut analysis) = fixture();
        analysis["productLock"]["needsSelection"] = json!(true);
        assert!(lock_product(&p, &analysis, &mut plan)
            .unwrap_err()
            .to_string()
            .contains("Cần chọn lại ảnh"));
        analysis["productLock"]["needsSelection"] = json!(false);
        analysis["productLock"]["imageIds"] = json!(["p99"]);
        assert!(lock_product(&p, &analysis, &mut plan).is_err());
    }
    #[test]
    fn edits_cannot_reintroduce_disputed_or_invented_quantities() {
        let (p, mut plan, analysis) = fixture();
        lock_product(&p, &analysis, &mut plan).unwrap();
        lock_cast(&mut plan);
        let plan = crate::creative::recompile(plan).unwrap();
        for edit in ["100 W", "IP68", "Tải trọng 99kg"] {
            let mut changed = plan.clone();
            changed.notes = edit.into();
            assert!(crate::creative::recompile(changed).is_err(), "{edit}");
        }
        let mut input = p;
        input["creativeInput"]["edits"]["mainLine"] = json!("Đèn 500W");
        assert!(lock_product(&input, &analysis, &mut plan.clone()).is_err());
    }
    #[test]
    fn quantities_handle_spacing_case_decimal_without_matching_timeline() {
        assert_eq!(
            quantities("100 W, IP68, 1,5 kg; 0–3 giây"),
            BTreeSet::from(["100w".into(), "ip68".into(), "1.5kg".into()])
        );
        assert!(quantities("KOL 1 chuyển 3 sản phẩm, 1080p, 30s").is_empty());
    }
    #[test]
    fn cast_contracts_cover_multiple_kols_and_do_not_change_when_compiling() {
        let (p, mut plan, analysis) = fixture();
        lock_product(&p, &analysis, &mut plan).unwrap();
        lock_cast(&mut plan);
        let roles = plan.roles.clone();
        let first = crate::creative::recompile(plan).unwrap();
        let second = crate::creative::recompile(first.clone()).unwrap();
        assert_eq!(second.roles, roles);
        assert_eq!(first.prompt, second.prompt);
        assert!(roles.iter().all(|r| !text(r, "wardrobe", "").is_empty()));
        assert!(roles
            .iter()
            .all(|r| text(r, "wardrobe", "").contains("sơ mi dài tay")));
    }
    #[test]
    fn provider_cannot_reintroduce_omitted_wattage_in_output_metadata() {
        let payload =
            json!({"creativePlan":{"version":3,"productLock":{"name":"Đèn pha ATH LIGHTING"}}});
        assert_eq!(
            output_title(&payload, "ATH LIGHTING 500W"),
            "Đèn pha ATH LIGHTING"
        );
        assert_eq!(output_title(&json!({}), "Legacy title"), "Legacy title");
        let (_, mut plan, _) = fixture();
        plan.roles[0]["wardrobe"] = json!("áo trơn xanh navy, quần đen");
        concrete_wardrobe(&mut plan);
        assert_eq!(
            plan.roles[0]["wardrobe"],
            "áo sơ mi dài tay xanh navy, quần đen"
        );
    }
}
