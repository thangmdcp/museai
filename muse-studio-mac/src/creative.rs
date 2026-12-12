//! Local creative planner. No model call, no reference-image duplication and no job submission.
use crate::store::text;
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Preset {
    id: String,
    name: String,
    hook: String,
    demo: String,
    unboxing: bool,
    silent: bool,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CreativePlan {
    pub version: u8,
    pub preset_id: String,
    pub preset_name: String,
    pub title: String,
    pub scene: String,
    pub source_setting: String,
    pub source_niche: String,
    pub density: String,
    pub reference_cast: usize,
    pub supporting_cast: usize,
    pub background_extras: usize,
    pub product_copies: usize,
    pub pov: bool,
    pub voiceover: bool,
    pub duration: u64,
    pub aspect_ratio: String,
    pub resolution: String,
    pub language: String,
    pub hook_variant: usize,
    pub hook: String,
    pub demo: String,
    pub main_line: String,
    pub supporting_line: String,
    pub cta: String,
    pub notes: String,
    pub facts: Vec<String>,
    pub narration: String,
    pub beats: Vec<Value>,
    pub roles: Vec<Value>,
    pub prompt: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub input_fingerprint: String,
    #[serde(default)]
    pub context_fingerprint: String,
    #[serde(default)]
    pub analysis: Value,
    #[serde(default)]
    pub hooks: Vec<String>,
    #[serde(default)]
    pub product_lock: Value,
    #[serde(default)]
    pub character_mode: String,
    #[serde(default)]
    pub drama_style: String,
    #[serde(default)]
    pub dialogue_cues: Vec<crate::dialogue::DialogueCue>,
}

fn catalog() -> Vec<Preset> {
    serde_json::from_str(include_str!("../ui/src/lib/creative-presets.json"))
        .expect("validated creative catalog")
}
pub(crate) fn bounded(p: &Value, key: &str, default: usize, max: usize) -> Result<usize> {
    match p.get(key) {
        None | Some(Value::Null) => Ok(default),
        Some(value) => value
            .as_u64()
            .filter(|n| *n <= max as u64)
            .map(|n| n as usize)
            .with_context(|| format!("{key} ngoài giới hạn 0–{max}")),
    }
}
fn clean(value: &str, max: usize) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max)
        .collect()
}
pub(crate) fn auto_scene(setting: &str, niche: &str) -> (String, usize, usize) {
    let lower = setting.to_lowercase();
    if ["kho", "xưởng", "nhà máy", "warehouse", "factory", "workshop"]
        .iter()
        .any(|word| {
            lower
                .split(|c: char| !c.is_alphabetic())
                .any(|part| part == *word)
        })
    {
        return (setting.to_string(), 12, 20);
    }
    if [
        "sân vận động",
        "công viên",
        "quảng trường",
        "đường chạy",
        "stadium",
        "park",
        "square",
    ]
    .iter()
    .any(|word| lower.contains(word))
    {
        return (setting.to_string(), 6, 2);
    }
    if !setting.is_empty() {
        return (setting.to_string(), 1, 3);
    }
    match niche {
        "gardening_plants" => ("Sân vườn nhà sáng tự nhiên nhiều cây xanh, thảm cỏ và bàn chậu cây ngoài trời, ánh nắng nhẹ chân thực.".into(), 2, 4),
        "sports_fitness" => ("Công viên cây xanh hoặc sân vận động đường chạy tartan thoáng rộng, ánh nắng tự nhiên (hoặc góc tập gym gọn sạch phù hợp dụng cụ), có người tập luyện nhẹ ở hậu cảnh.".into(), 4, 2),
        "furniture_storage" => ("Phòng khách / phòng ngủ chung cư hiện đại sáng tự nhiên cạnh tủ tường gỗ, không gian rộng đủ nhìn trọn kích thước kệ/tủ và đồ dùng sắp xếp gọn.".into(), 1, 3),
        "home_appliances" => ("Bếp gia đình hiện đại sáng rõ với mặt bàn đá sạch sẽ, tủ bếp gọn gàng và ổ cắm thực tế để test thiết bị.".into(), 1, 3),
        "beauty_cosmetics" => ("Bàn trang điểm / quầy thử mỹ phẩm ánh sáng dịu trong phòng sáng sủa gọn gàng, gương và phụ kiện chăm da tối giản.".into(), 2, 5),
        "fashion_apparel" => ("Phòng thay đồ sáng đẹp có gương toàn thân hoặc góc cửa hàng thời trang gọn gàng, treo các mẫu phối đồ thực tế.".into(), 2, 6),
        "vehicles_tools" => ("Sân trước nhà / vỉa hè gọn thoáng cạnh xe máy thực tế hoặc góc bàn kỹ thuật workshop ánh sáng tự nhiên rõ nét để lắp thử và test tải trọng.".into(), 1, 3),
        "food_beverage" => ("Bàn ăn gỗ sạch sẽ hoặc quầy bếp sáng tự nhiên với khay đĩa gọn gàng, ánh sáng tôn màu thực phẩm.".into(), 1, 5),
        "mom_baby_toys" => ("Phòng sinh hoạt gia đình ấm áp, thảm sàn sạch sẽ an toàn và ánh sáng tự nhiên dịu mắt.".into(), 1, 3),
        "tech_gadgets" => ("Bàn làm việc công nghệ tối giản, ánh sáng studio rõ nét cạnh màn hình và phụ kiện gọn gàng.".into(), 2, 5),
        _ => ("Không gian sinh hoạt gia đình sáng tự nhiên rộng thoáng phù hợp đúng công năng thực tế của sản phẩm.".into(), 1, 3),
    }
}

pub fn plan(p: &Value) -> Result<CreativePlan> {
    let presets = catalog();
    let title = clean(text(p, "title", ""), 240);
    if title.is_empty() {
        bail!("Thiếu tên sản phẩm");
    }
    let source_niche = match text(p, "niche", "auto") {
        "" => "auto",
        value => value,
    };
    let niche = if source_niche == "auto" {
        crate::engine::detect_product_niche(&title)
    } else {
        source_niche
    };
    let preset_voiceover = p.get("voiceover").and_then(Value::as_bool).unwrap_or(true);
    let reference_cast = bounded(p, "referenceCast", 1, 8)?;
    let chosen_preset_id = crate::brief::resolve_auto_preset_id(
        text(p, "presetId", "realistic_in_use_no_box"),
        niche,
        &title,
        text(p, "description", ""),
        preset_voiceover,
        reference_cast.max(1),
        &title,
    );
    let preset = presets
        .iter()
        .find(|item| item.id == chosen_preset_id)
        .context("Kịch bản không hợp lệ")?;
    let language = text(p, "language", "vi");
    if language != "vi" {
        bail!("Mẫu tối ưu hiện hỗ trợ tiếng Việt; hãy giữ luồng tùy chỉnh cho ngôn ngữ khác");
    }
    let seconds = text(p, "duration", "15s")
        .trim_end_matches('s')
        .parse::<u64>()
        .context("Thời lượng không hợp lệ")?;
    if !(5..=60).contains(&seconds) {
        bail!("Thời lượng cần nằm trong 5–60 giây");
    }
    let pov = p["pov"] == true;
    if pov && reference_cast != 0 {
        bail!("POV 100% không dùng ảnh khuôn mặt; không tự bỏ ảnh KOL trong chế độ khác");
    }
    let density = text(p, "density", "auto");
    if !matches!(density, "auto" | "custom") {
        bail!("Mật độ cảnh không hợp lệ");
    }
    let setting = clean(text(p, "customSetting", ""), 1000);
    let (scene, extras, copies) = auto_scene(&setting, niche);
    let default_support = 3usize.saturating_sub(reference_cast.max(1));
    let supporting_cast = if density == "custom" {
        bounded(p, "supportingCast", default_support, 10)?
    } else {
        default_support
    };
    let background_extras = if density == "custom" {
        bounded(p, "backgroundExtras", extras, 20)?
    } else {
        extras
    };
    let product_copies = if density == "custom" {
        bounded(p, "productCopies", copies, 30)?.max(1)
    } else {
        copies
    };
    let voiceover = p.get("voiceover").and_then(Value::as_bool).unwrap_or(true) && !preset.silent;
    let variant = bounded(p, "hookVariant", 0, 10000)? % 5;
    let product_name = title
        .split_whitespace()
        .take(7)
        .collect::<Vec<_>>()
        .join(" ");
    let hooks = [
        preset.hook.clone(),
        format!("Nhìn gần {product_name}, bạn sẽ xem chi tiết nào trước?"),
        "Trước khi chọn, cùng xem món này dùng ra sao nhé.".into(),
        "Một người thử, cả nhóm cùng nhìn kỹ thao tác này nhé.".into(),
        "Ở bối cảnh này, dùng món này thế nào cho hợp?".into(),
    ];
    let edits = &p["edits"];
    let edited = |key: &str, default: &str, max: usize| -> Result<String> {
        let value = text(edits, key, default).trim();
        if value.chars().count() > max {
            bail!("{key} quá dài; hãy rút gọn trước khi áp dụng");
        }
        Ok(value.to_string())
    };
    let mut facts: Vec<String> = p["attributes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let name = clean(text(item, "name", ""), 60);
            let value = clean(text(item, "value", ""), 100);
            (!name.is_empty() && !value.is_empty()).then_some(format!("{name}: {value}"))
        })
        .take(3)
        .collect();
    if facts.is_empty() {
        let description = clean(text(p, "description", ""), 160);
        if !description.is_empty() {
            facts.push(format!("Mô tả được cung cấp: {description}"));
        }
    }
    let hook = edited("hook", &hooks[variant], 240)?;
    let demo = edited("demo", &preset.demo, 700)?;
    if hook.is_empty() || demo.is_empty() {
        bail!("Hook và thao tác demo không được để trống");
    }
    let default_main = if let Some(fact) = facts
        .iter()
        .find(|fact| fact.split_whitespace().count() <= 9)
    {
        format!("Thông tin được cung cấp: {fact}. Cùng nhìn thao tác thực tế.")
    } else {
        "Mình nhìn kỹ chi tiết, rồi thao tác đúng cách để xem có hợp nhu cầu không.".into()
    };
    let main_line = edited("mainLine", &default_main, 350)?;
    let has_partner = reference_cast > 1 || supporting_cast > 0;
    let supporting_line = if has_partner {
        edited("supportingLine", "Để mình thử thao tác này.", 100)?
    } else {
        String::new()
    };
    let cta = edited("cta", "Xem thông số trước khi chọn nhé.", 160)?;
    let notes = text(p, "notes", "").trim().to_string();
    if notes.chars().count() > 8000 {
        bail!("Ghi chú quá dài (tối đa 8000 ký tự)");
    }
    let narration = if voiceover {
        [&hook, &main_line, &supporting_line, &cta]
            .into_iter()
            .filter(|line| !line.is_empty())
            .cloned()
            .collect::<Vec<_>>()
            .join(" ")
    } else {
        String::new()
    };
    let word_limit = seconds * 4;
    if narration.split_whitespace().count() as u64 > word_limit {
        bail!("Lời thoại quá dài cho {seconds}s; tối đa {word_limit} từ, nên giữ khoảng 35–45 từ cho 15s");
    }
    let mut roles = Vec::new();
    if !pov {
        for index in 0..reference_cast {
            roles.push(json!({"id":format!("kol_{}",index+1),"kind":"reference","referenceIndex":index,"action":if index == 0 {"Dẫn chính"} else {"Bạn diễn cùng nhóm"}}));
        }
        if reference_cast == 0 {
            roles.push(json!({"id":"lead","kind":"generated","action":"Người dẫn chính"}));
        }
        for index in 0..supporting_cast {
            roles.push(json!({"id":format!("support_{}",index+1),"kind":"generated","action":"Bạn diễn hỗ trợ thao tác, ngoại hình riêng ổn định"}));
        }
    }
    let hook_end = 3.min(seconds.saturating_sub(2));
    let demo_end = seconds.saturating_sub(3).max(hook_end + 1);
    let beats = vec![
        json!({"start":0,"end":hook_end,"action":"Hook: một thao tác nổi bật, nhóm được xuất hiện ngay"}),
        json!({"start":hook_end,"end":demo_end,"action":demo}),
        json!({"start":demo_end,"end":seconds,"action":"Kết quả nhìn thấy và CTA nhẹ; nhóm tiếp tục công việc"}),
    ];
    let mut plan = CreativePlan {
        version: 1,
        preset_id: preset.id.clone(),
        preset_name: preset.name.clone(),
        title,
        scene,
        source_setting: setting,
        source_niche: source_niche.into(),
        density: density.into(),
        reference_cast,
        supporting_cast,
        background_extras,
        product_copies,
        pov,
        voiceover,
        duration: seconds,
        aspect_ratio: text(p, "aspectRatio", "9:16").into(),
        resolution: text(p, "resolution", "1080p").into(),
        language: language.into(),
        hook_variant: variant,
        hook,
        demo,
        main_line,
        supporting_line,
        cta,
        notes,
        facts,
        narration,
        beats,
        roles,
        prompt: String::new(),
        source: "template".into(),
        input_fingerprint: String::new(),
        context_fingerprint: String::new(),
        analysis: Value::Null,
        hooks: vec![],
        product_lock: Value::Null,
        character_mode: String::new(),
        drama_style: String::new(),
        dialogue_cues: vec![],
    };
    plan.prompt = compile(&plan, preset);
    Ok(plan)
}

fn compile_v3(plan: &CreativePlan, preset: &Preset) -> String {
    let people = if plan.pov {
        format!(
            "POV không lộ mặt; {} người phối hợp qua tay.",
            1 + plan.supporting_cast
        )
    } else {
        let uniform = ["áo sơ mi dài tay ", "áo bảo hộ dài tay "]
            .into_iter()
            .find(|prefix| {
                !plan.roles.is_empty()
                    && plan.roles.iter().all(|r| {
                        text(r, "wardrobe", "").starts_with(prefix)
                            && text(r, "wardrobe", "").ends_with(", quần đen")
                    })
            });
        let roles = plan
            .roles
            .iter()
            .map(|r| {
                let wardrobe = text(r, "wardrobe", "");
                let wardrobe = uniform
                    .and_then(|prefix| wardrobe.strip_prefix(prefix))
                    .and_then(|s| s.strip_suffix(", quần đen"))
                    .unwrap_or(wardrobe);
                format!(
                    "{}: {}; {}; {}",
                    text(r, "id", ""),
                    text(r, "appearance", ""),
                    wardrobe,
                    text(r, "voice", "")
                )
            })
            .collect::<Vec<_>>()
            .join("; ");
        format!(
            "{}{roles}. Giữ ngoại hình/trang phục/giọng.",
            uniform
                .map(|prefix| format!("Mọi vai: {}, quần đen; màu: ", prefix.trim()))
                .unwrap_or_default()
        )
    };
    let timeline = plan
        .beats
        .iter()
        .map(|b| {
            let lines = plan
                .dialogue_cues
                .iter()
                .filter(|c| {
                    c.start >= b["start"].as_u64().unwrap_or(0)
                        && c.start < b["end"].as_u64().unwrap_or(0)
                })
                .map(|c| format!("{}–{}s {} nói “{}”", c.start, c.end, c.role_id, c.spoken()))
                .collect::<Vec<_>>()
                .join("; ");
            format!(
                "{}–{}s {}{}",
                b["start"],
                b["end"],
                text(b, "action", ""),
                if lines.is_empty() {
                    String::new()
                } else {
                    format!("; {lines}")
                }
            )
        })
        .collect::<Vec<_>>()
        .join("; ");
    let mut speech: String = if plan.version == 4 && plan.voiceover {
        if plan.pov {
            "Nói hook từ giây 0, cấm đọc mã vai/nói chồng; không lộ mặt.".into()
        } else {
            "Giây 0 nhìn camera nói hook, khớp miệng. Cấm dạo đầu im lặng/đọc mã/nói chồng.".into()
        }
    } else if plan.voiceover {
        format!(
            "Dẫn: “{}” “{}”. Đáp: “{}”. Chốt: “{}”. Cấm đọc mã/nói chồng.",
            plan.hook, plan.main_line, plan.supporting_line, plan.cta
        )
    } else {
        format!(
            "Không thoại/thuyết minh. Hook hình: {}. Chốt hình: {}.",
            plan.hook, plan.cta
        )
    };
    if plan
        .dialogue_cues
        .iter()
        .any(|c| !c.spoken_text.is_empty() && c.spoken_text != c.text)
    {
        speech
            .push_str(" Đọc nguyên văn lời thoại đã viết bằng chữ; không đánh vần ký hiệu đơn vị.");
    }
    format!("MP4 ~ {}s, {}, {}. {}.\nĐịa điểm: {}.\nMẫu: {} — {}. Ảnh product_{}: giữ màu/bao bì/chi tiết. {}\n{} {} người nền làm việc im lặng; {} món cùng mẫu, chính tiền cảnh. Nhóm chuyền/giữ/demo từ hook.\nNhịp: {}.\n{} Âm thao tác; nhạc không lời, không watermark.\nCăn cứ: {}. Không đọc/suy đoán nhãn số trong ảnh.\nTối đa {} đoạn, mỗi đoạn một thao tác. Nối người/vật, ghép ffmpeg; không hiệu ứng/storyboard/ảnh phụ. Giữ ≥90%, không cắt/tăng tốc. Đính kèm MP4.{}",
        plan.duration,plan.aspect_ratio,plan.resolution,preset.name,plan.scene,text(&plan.product_lock,"name",""),text(&plan.product_lock,"appearance",""),text(&plan.product_lock,"anchorImageId","p0"),if preset.unboxing {"Mở một hộp."}else{"Không mở hộp."},people,plan.background_extras,plan.product_copies,timeline,speech,if plan.facts.is_empty(){"chỉ đặc điểm nhìn thấy".into()}else{plan.facts.iter().filter(|fact| !fact.starts_with("Thiết bị thông minh:") && !fact.starts_with("Loại bóng đèn:")).cloned().collect::<Vec<_>>().join("; ")},plan.duration.div_ceil(10),if plan.notes.is_empty(){String::new()}else{format!("\nGhi chú: {}",plan.notes)})
}

fn compile(plan: &CreativePlan, preset: &Preset) -> String {
    if plan.version >= 3 {
        return compile_v3(plan, preset);
    }
    let cast = if plan.pov {
        format!("POV 100%, không lộ mặt; nhóm {} người thể hiện qua tay, thao tác và hoạt động nền. Có khoảng {} người làm nền.", 1 + plan.supporting_cast, plan.background_extras)
    } else {
        let identity = if plan.reference_cast == 0 {
            "Một người dẫn do AI tạo, ngoại hình nhất quán.".to_string()
        } else {
            format!(
                "Giữ khuôn mặt của {} KOL đúng thứ tự ảnh.",
                plan.reference_cast
            )
        };
        let dialogue = if plan.reference_cast > 1 || plan.supporting_cast > 0 {
            "Người dẫn nói chính, một bạn đáp ngắn"
        } else {
            "Chỉ người dẫn nói"
        };
        format!("{identity} Thêm {} bạn diễn ngoại hình riêng, nhất quán; {} người nền làm việc. {dialogue}; người nền không nói. Nhóm xuất hiện ngay từ hook.",plan.supporting_cast,plan.background_extras)
    };
    let audio = if plan.voiceover {
        let reply = if plan.supporting_line.is_empty() {
            String::new()
        } else {
            format!(" Bạn diễn: “{}”.", plan.supporting_line)
        };
        format!("Thoại Việt tự nhiên, không nói chồng. Dẫn: “{}” “{}”.{reply} Chốt: “{}”. Nhạc nhỏ, tiếng thao tác rõ. Không đọc tên vai thành tiếng.",plan.hook,plan.main_line,plan.cta)
    } else {
        format!("Không lời nói, không thuyết minh; nhóm phối hợp bằng hành động. Chữ gợi ý mở đầu: “{}”. Chốt hình ảnh: “{}”. Mỗi nhịp nổi bật một âm thanh thao tác, nhạc nhỏ.",plan.hook,plan.cta)
    };
    let assembly = if plan.duration > 10 {
        format!("Tạo tối đa {} clip nối tiếp trong cùng bối cảnh, ghép thẳng bằng ffmpeg thành một MP4 khoảng {}s, giữ toàn bộ nếu dài hơn; không cắt phần dư hoặc tăng tốc, không cần hiệu ứng chuyển cảnh.",plan.duration.div_ceil(10),plan.duration)
    } else {
        "Tạo một clip hoàn chỉnh; không cần ghép nhiều clip.".into()
    };
    let timeline = plan
        .beats
        .iter()
        .map(|b| format!("{}–{}s: {}", b["start"], b["end"], text(b, "action", "")))
        .collect::<Vec<_>>()
        .join("; ");
    if plan.version == 2 {
        let people = if plan.pov {
            format!(
                "POV không lộ mặt, {} người phối hợp qua tay; {} người nền.",
                1 + plan.supporting_cast,
                plan.background_extras
            )
        } else {
            format!("Giữ đúng {} khuôn mặt KOL theo thứ tự ảnh; thêm {} bạn diễn nhất quán, {} người làm nền im lặng. KOL dẫn; bạn diễn chuyền sản phẩm, hỗ trợ demo, đáp ngắn. Không nói chồng; nhóm hiện từ hook.",plan.reference_cast,plan.supporting_cast,plan.background_extras)
        };
        let speech = if plan.voiceover {
            format!(
                "Thoại Việt: KOL: “{}” “{}”. Bạn diễn: “{}”. Chốt: “{}”.",
                plan.hook, plan.main_line, plan.supporting_line, plan.cta
            )
        } else {
            format!(
                "Không thoại. Hook hình/âm thanh: {}. Chốt: {}.",
                plan.hook, plan.cta
            )
        };
        let output = if plan.duration > 10 {
            format!("Ghép tối đa {} clip bằng ffmpeg, cùng bối cảnh; giữ toàn bộ nếu dài hơn mục tiêu, không cắt hoặc tăng tốc.",plan.duration.div_ceil(10))
        } else {
            "Một clip hoàn chỉnh, giữ phần dư.".into()
        };
        return format!("Tạo MP4 khoảng {}s, {}, {}. Sản phẩm: {}. Phong cách: {}.\nBối cảnh: {}\n{} Trang phục nhất quán.\nKhoảng {} món cùng mẫu; một món rõ tiền cảnh. Giữ mẫu, màu, bao bì theo ảnh, không trộn biến thể. {}\nNhịp: {}\n{} Tiếng thao tác rõ, nhạc nhỏ.\nThông tin có căn cứ: {}. Không bịa thông số, doanh số hoặc kết quả.\n{} Đính kèm MP4.\nGhi chú: {}",plan.duration,plan.aspect_ratio,plan.resolution,plan.title,preset.name,plan.scene,people,plan.product_copies,if preset.unboxing{"Chỉ mở một hộp."}else{"Không mở hộp."},timeline,speech,plan.facts.join("; "),output,plan.notes);
    }
    format!("Tạo video khoảng {}s, {}, {}, sản phẩm: {}. Phong cách: {}\nBối cảnh: {}\n{} Trang phục hợp việc, nhất quán. Mỗi nhịp một hành động, không tách cảnh cho từng người phụ.\nHàng hóa: khoảng {} món cùng mẫu, một món rõ ở tiền cảnh, phần còn lại xếp/luân chuyển tự nhiên. Giữ mẫu, màu, bao bì theo ảnh; ảnh nhiều góc là cùng sản phẩm. {}\nNhịp: {}.\n{}\nThông tin có sẵn: {}. Không bịa thông số, lượng đơn, đánh giá hay quyền sở hữu kho/xưởng. Không dựng kết quả vượt dữ liệu.\n{} Trả video đính kèm hoàn chỉnh, không cần viết lại storyboard.\nGhi chú người dùng: {}",plan.duration,plan.aspect_ratio,plan.resolution,plan.title,preset.name,plan.scene,cast,plan.product_copies,if preset.unboxing {"Chỉ mở một hộp, người bên cạnh nhận và kiểm tra."} else {"Không mở hộp, không xé bao bì."},timeline,audio,if plan.facts.is_empty() {"chỉ dựa tên và ảnh; không suy đoán tính năng ẩn".into()} else {plan.facts.join("; ")},assembly,plan.notes)
}

pub fn recompile(mut plan: CreativePlan) -> Result<CreativePlan> {
    crate::consistency::concrete_wardrobe(&mut plan);
    crate::dialogue::rebuild(&mut plan)?;
    let preset = catalog()
        .into_iter()
        .find(|p| p.id == plan.preset_id)
        .context("Phong cách không hợp lệ")?;
    plan.narration = if plan.version == 4 {
        crate::dialogue::narration(&plan)
    } else if plan.voiceover {
        [
            &plan.hook,
            &plan.main_line,
            &plan.supporting_line,
            &plan.cta,
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .cloned()
        .collect::<Vec<_>>()
        .join(" ")
    } else {
        String::new()
    };
    if plan.narration.split_whitespace().count() as u64 > plan.duration * 4 {
        bail!("Lời thoại quá dài cho thời lượng đã chọn");
    }
    if plan.notes.chars().count() > 8000
        || plan.scene.len() > 3000
        || plan.hook.len() > 1000
        || plan.demo.len() > 4000
        || plan.narration.len() > 8000
    {
        bail!("Nội dung quá dài");
    }
    if !(5..=60).contains(&plan.duration)
        || plan.reference_cast > 8
        || plan.supporting_cast > 10
        || plan.background_extras > 20
        || !(1..=30).contains(&plan.product_copies)
    {
        bail!("Cấu hình cảnh vượt giới hạn");
    }
    if !(3..=8).contains(&plan.beats.len()) {
        bail!("Cần 3–8 nhịp cảnh");
    }
    let mut previous = 0;
    for beat in &plan.beats {
        let start = beat["start"].as_u64().context("Thiếu mốc bắt đầu")?;
        let end = beat["end"].as_u64().context("Thiếu mốc kết thúc")?;
        if start != previous
            || end <= start
            || end > plan.duration
            || text(beat, "action", "").trim().is_empty()
        {
            bail!("Nhịp cảnh không liên tục hoặc thiếu hành động");
        }
        previous = end;
    }
    if previous != plan.duration {
        bail!("Nhịp cảnh không khớp thời lượng");
    }
    crate::consistency::validate(&plan)?;
    plan.prompt = compile(&plan, &preset);
    Ok(plan)
}

/// Rebuild only from the reviewed snapshot. Never silently re-plan a submitted job.
pub fn validate_submission(p: &mut Value) -> Result<()> {
    if p.get("creativePlan").is_none_or(Value::is_null) {
        return Ok(());
    }
    let plan: CreativePlan = serde_json::from_value(p["creativePlan"].clone())
        .context("Bản kịch bản tối ưu không hợp lệ")?;
    if ![1, 2, 3, 4].contains(&plan.version) {
        bail!("Phiên bản kịch bản không được hỗ trợ");
    }
    let count = p["referenceImages"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|item| item["role"] == "character")
        .count();
    let seconds = text(p, "duration", "")
        .trim_end_matches('s')
        .parse::<u64>()
        .unwrap_or(0);
    let pov = p["povPercent"]
        .as_i64()
        .map_or(p["cameraFocus"] == "pov", |percent| percent == 100);
    if count != plan.reference_cast
        || seconds != plan.duration
        || pov != plan.pov
        || text(p, "language", "vi") != plan.language
        || text(p, "aspectRatio", "9:16") != plan.aspect_ratio
        || text(p, "resolution", "1080p") != plan.resolution
        || clean(text(p, "productTitle", text(p, "title", "")), 240) != plan.title
        || p["voiceover"].as_bool().unwrap_or(true) != plan.voiceover
        || text(p, "niche", "auto") != plan.source_niche
        || p["crowdExtras"]
            .as_u64()
            .unwrap_or(plan.background_extras as u64)
            != plan.background_extras as u64
        || clean(text(p, "customSetting", ""), 1000) != plan.source_setting
        || text(p, "presetId", &plan.preset_id) != plan.preset_id
    {
        bail!(
            "Cấu hình đã đổi sau khi duyệt kịch bản. Hãy mở Tối ưu kịch bản để xem và áp dụng lại"
        );
    }
    crate::consistency::validate(&plan)?;
    crate::dialogue::validate(&plan)?;
    let preset = catalog()
        .into_iter()
        .find(|item| item.id == plan.preset_id)
        .context("Kịch bản không hợp lệ")?;
    let narration = if plan.version == 4 {
        crate::dialogue::narration(&plan)
    } else if plan.voiceover {
        [
            &plan.hook,
            &plan.main_line,
            &plan.supporting_line,
            &plan.cta,
        ]
        .into_iter()
        .filter(|line| !line.is_empty())
        .cloned()
        .collect::<Vec<_>>()
        .join(" ")
    } else {
        String::new()
    };
    if plan.reference_cast > 8
        || plan.supporting_cast > 10
        || plan.background_extras > 20
        || !(1..=30).contains(&plan.product_copies)
        || !(5..=60).contains(&plan.duration)
        || plan.language != "vi"
        || plan.narration != narration
        || narration.split_whitespace().count() as u64 > plan.duration * 4
    {
        bail!("Bản kịch bản vượt giới hạn hoặc lời thoại không khớp; hãy áp dụng lại");
    }
    if compile(&plan, &preset) != plan.prompt {
        bail!("Prompt không khớp bản đã duyệt; hãy áp dụng lại kịch bản");
    }
    p["prompt"] = json!(plan.prompt);
    p["scriptText"] = json!(plan.narration);
    crate::consistency::render_references(p, &plan)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_preset_supports_warehouse_groups_and_compact_timelines() {
        let presets = catalog();
        assert_eq!(presets.len(), 15);
        for preset in presets {
            for refs in [0, 1, 3, 5] {
                for scene in ["Kho xưởng đóng gói", "Cửa hàng", "Sân vườn", ""] {
                    let p = plan(&json!({"title":"Loa Bluetooth mini","presetId":preset.id,"customSetting":scene,"referenceCast":refs,"niche":"tech_gadgets"})).unwrap();
                    assert_eq!(p.reference_cast, refs);
                    assert_eq!(
                        p.roles.iter().filter(|r| r["kind"] == "reference").count(),
                        refs
                    );
                    assert_eq!(p.duration, 15);
                    assert_eq!(p.beats[0]["end"], 3);
                    assert_eq!(p.beats[2]["end"], 15);
                    assert!(p.prompt.contains("tối đa 2 clip"));
                    assert!(!p.prompt.contains("STEP 1"));
                    assert!(!p.prompt.contains("0–10s"));
                    if scene == "Kho xưởng đóng gói" {
                        assert_eq!(p.background_extras, 12);
                        assert_eq!(p.product_copies, 20);
                    }
                    if refs == 1 {
                        assert_eq!(p.supporting_cast, 2);
                    }
                    if preset.silent {
                        assert!(!p.voiceover);
                        assert!(p.narration.is_empty());
                    } else {
                        assert!((30..=50).contains(&p.narration.split_whitespace().count()));
                    }
                    let words = p.prompt.split_whitespace().count();
                    assert!(words <= 350, "{}: {words} words", preset.id);
                }
            }
        }
    }
    #[test]
    fn pov_custom_density_variants_and_actual_durations() {
        let p = plan(&json!({"title":"Đèn LED", "pov":true,"referenceCast":0,"density":"custom","supportingCast":4,"backgroundExtras":5,"productCopies":20,"duration":"30s","voiceover":false})).unwrap();
        assert!(p.roles.is_empty());
        assert!(p.prompt.contains("không lộ mặt"));
        assert!(p.prompt.contains("tối đa 3 clip"));
        assert_eq!(p.beats[2]["end"], 30);
        assert_eq!(p.product_copies, 20);
        assert!(p.narration.is_empty());
        assert!(
            p.prompt.contains(&p.hook),
            "muted mode still needs its reviewed visual hook"
        );
        let solo = plan(&json!({"title":"Loa","referenceCast":1,"density":"custom","supportingCast":0,"backgroundExtras":0,"productCopies":1})).unwrap();
        assert!(solo.supporting_line.is_empty());
        assert!(!solo.prompt.contains("một bạn đáp"));
        let a = plan(&json!({"title":"Loa","hookVariant":0})).unwrap();
        let b = plan(&json!({"title":"Loa","hookVariant":1})).unwrap();
        assert_ne!(a.hook, b.hook);
        assert_eq!(a.demo, b.demo);
        assert_eq!(
            a.prompt,
            plan(&json!({"title":"Loa","hookVariant":0}))
                .unwrap()
                .prompt
        );
        let long = plan(&json!({"title":"Loa","duration":"60s"})).unwrap();
        assert_eq!(long.beats[2]["end"], 60);
        assert!(long.prompt.contains("tối đa 6 clip"));
        let forty = plan(&json!({"title":"Loa","duration":"40s"})).unwrap();
        assert_eq!(forty.beats[2]["end"], 40);
        assert!(forty.prompt.contains("không cắt phần dư"));
        assert!(plan(
            &json!({"title":"Loa","duration":"10s","edits":{"mainLine":"từ ".repeat(80)}})
        )
        .is_err());
        assert!(plan(&json!({"title":"Loa","language":"en"})).is_err());
        assert!(plan(&json!({"title":"Loa","pov":true,"referenceCast":1})).is_err());
        assert!(plan(&json!({"title":"Loa","density":"custom","backgroundExtras":21})).is_err());
    }
    #[test]
    fn submission_uses_reviewed_snapshot_and_rejects_stale_edits() {
        let input = json!({"title":"Loa","customSetting":"Nhà kho","referenceCast":1,"notes":"Giữ logo","attributes":[{"name":"Pin","value":"20 giờ"}]});
        let plan = plan(&input).unwrap();
        let payload = json!({"title":"Loa","productTitle":"Loa","prompt":"unused old text","duration":"15s","aspectRatio":"9:16","resolution":"1080p","language":"vi","voiceover":true,"povPercent":20,"customSetting":"Nhà kho","referenceImages":[{"role":"character","b64":"fixture"}],"creativePlan":plan});
        let mut valid = payload.clone();
        validate_submission(&mut valid).unwrap();
        assert_eq!(valid["prompt"], plan.prompt);
        assert_eq!(valid["scriptText"], plan.narration);
        for (key, value) in [
            ("duration", json!("30s")),
            ("customSetting", json!("Bếp")),
            ("resolution", json!("720p")),
            ("voiceover", json!(false)),
            ("referenceImages", json!([])),
        ] {
            let mut bad = payload.clone();
            bad[key] = value;
            assert!(validate_submission(&mut bad).is_err(), "{key}");
        }
        let mut bad = payload.clone();
        bad["creativePlan"]["narration"] = json!("tampered");
        assert!(validate_submission(&mut bad).is_err());
        let mut bad = payload;
        bad["creativePlan"]["prompt"] = json!("tampered");
        assert!(validate_submission(&mut bad).is_err());
    }
    #[test]
    fn outdoor_sports_and_public_settings_resolve_extras_cleanly() {
        for (setting, expected_min) in [
            ("Sân vận động ngoài trời đường chạy tartan", 6usize),
            ("Công viên cây xanh buổi sáng", 6usize),
            ("Quảng trường ngoài trời rộng rãi", 6usize),
        ] {
            let (_desc, extras, _copies) = auto_scene(setting, "sports_fitness");
            assert!(extras >= expected_min, "setting {setting} extras {extras}");
        }
        let (auto_sport_scene, auto_extras, _) = auto_scene("", "sports_fitness");
        assert!(auto_sport_scene.contains("Sân vận động") || auto_sport_scene.contains("sân vận động"));
        assert!(auto_extras >= 4);
    }
}
