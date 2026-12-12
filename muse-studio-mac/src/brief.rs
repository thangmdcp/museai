//! Local source brief. Muse owns the screenplay and rendering in one request.
use crate::store::text;
use anyhow::{bail, Context, Result};
use serde_json::{json, Value};

fn short(raw: &str, max: usize) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max)
        .collect()
}
fn description(raw: &str) -> String {
    short(
        &raw.lines()
            .filter(|line| {
                ![
                    "inbox",
                    "theo dõi",
                    "phiếu giảm",
                    "đơn hàng",
                    "giao ngay",
                    "khách hàng",
                    "địa chỉ",
                    "bảo hành",
                    "điều khoản",
                    "phàn nàn",
                    "complaint",
                    "khiếu nại",
                    "bảo lưu quyền",
                    "chịu trách nhiệm",
                ]
                .iter()
                .any(|word| line.to_lowercase().contains(word))
            })
            .collect::<Vec<_>>()
            .join(" "),
        360,
    )
}
fn infer_kol_gender(label: &str) -> Option<&'static str> {
    let lower = label.to_lowercase();
    let tokens: Vec<&str> = lower
        .split(|c: char| !c.is_alphabetic())
        .filter(|s| !s.is_empty())
        .collect();
    let has_female = ["nữ", "nu", "cô", "chị", "gái", "nàng", "bà", "female", "woman", "girl", "lady"]
        .iter()
        .any(|w| tokens.contains(w));
    let has_male = ["nam", "anh", "trai", "chàng", "ông", "chú", "male", "man", "boy", "guy"]
        .iter()
        .any(|w| tokens.contains(w));
    match (has_male, has_female) {
        (true, false) => Some("male"),
        (false, true) => Some("female"),
        _ => None,
    }
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum TargetAgeGroup {
    SeniorFamily,
    YoungFamily,
    YouthActive,
    MatureDiverse,
}

pub fn detect_target_age_group(title: &str, desc: &str, preset_id: &str) -> TargetAgeGroup {
    if preset_id == "family_gift_care" {
        return TargetAgeGroup::SeniorFamily;
    }
    let combined = format!("{} {}", title, desc).to_lowercase();
    if [
        "người lớn tuổi",
        "người già",
        "tuổi già",
        "ông bà",
        "bố mẹ",
        "cha mẹ",
        "thuốc giảm đau",
        "giảm đau",
        "xương khớp",
        "bổ khớp",
        "huyết áp",
        "đo huyết áp",
        "đường huyết",
        "hoạt huyết",
        "áo người già",
        "áo trung niên",
        "quần áo trung niên",
        "bếp sưởi",
        "quạt sưởi",
        "máy sưởi",
        "đèn sưởi",
        "ghế bập bênh",
        "ghế thư giãn",
        "ghế massage",
        "gậy chống",
        "xe lăn",
        "massage cổ vai gáy",
        "dầu nóng",
        "cao dán",
        "sữa tiểu đường",
        "sữa người già",
    ]
    .iter()
    .any(|k| combined.contains(k))
    {
        return TargetAgeGroup::SeniorFamily;
    }
    if [
        "cho bé",
        "trẻ em",
        "mẹ và bé",
        "mẹ & bé",
        "sơ sinh",
        "bình sữa",
        "xe tập đi",
        "đồ chơi",
        "học sinh",
        "tã",
        "bỉm",
    ]
    .iter()
    .any(|k| combined.contains(k))
    {
        return TargetAgeGroup::YoungFamily;
    }
    if [
        "giày chạy",
        "nhảy dây",
        "đá cầu",
        "thể thao",
        "chạy bộ",
        "tập gym",
        "con lăn",
        "máy chạy bộ",
        "cầu lông",
        "bóng đá",
        "bóng rổ",
        "pickleball",
        "gen z",
        "gen-z",
        "gaming",
        "led rgb",
        "hoodie",
        "babydoll",
    ]
    .iter()
    .any(|k| combined.contains(k))
    {
        return TargetAgeGroup::YouthActive;
    }
    TargetAgeGroup::MatureDiverse
}

fn ai_cast_profile(
    index: usize,
    gender_mix: &str,
    age_group: TargetAgeGroup,
    main_count: usize,
) -> (&'static str, String, String) {
    let gender = match gender_mix {
        "male" => "male",
        "female" => "female",
        _ => match index % 3 {
            1 => "female",
            _ => "male",
        },
    };
    if age_group == TargetAgeGroup::SeniorFamily {
        if main_count <= 1 {
            return if gender == "male" {
                (
                    "male",
                    "CHỈ GIỌNG NAM trung/cao tuổi trầm ấm hiền hậu (~62t), nói rõ ràng chân tình; giữ cố định 100% toàn video".to_string(),
                    "Nam KOL AI chính #1 (bác nam lớn tuổi ~62t, tóc điểm bạc gọn gàng, áo len/sơ mi vải linen ấm áp phúc hậu)".to_string(),
                )
            } else {
                (
                    "female",
                    "CHỈ GIỌNG NỮ trung/cao tuổi ấm áp hiền hòa (~60t), nói rõ ràng chân tình; giữ cố định 100% toàn video".to_string(),
                    "Nữ KOL AI chính #1 (cô nữ lớn tuổi ~60t, tóc búi gọn điểm bạc nhẹ, áo cardigan/lụa nhã nhặn phúc hậu)".to_string(),
                )
            };
        }
        return match (index % 3, gender) {
            (0, "male") => (
                "male",
                "CHỈ GIỌNG NAM trẻ (~28t, vai con trai mua tặng/giới thiệu cho bố mẹ), ấm áp hiếu thảo rõ chữ; chỉ nói trong cảnh riêng của Vai #1".to_string(),
                "Nam KOL AI chính #1 (con trai ~28t mua quà cho bố mẹ, mặc áo polo/sơ mi sáng lịch sự)".to_string(),
            ),
            (0, _) => (
                "female",
                "CHỈ GIỌNG NỮ trẻ (~27t, vai con gái mua tặng/giới thiệu cho bố mẹ), nhẹ nhàng rõ chữ; chỉ nói trong cảnh riêng của Vai #1".to_string(),
                "Nữ KOL AI chính #1 (con gái ~27t mua quà cho bố mẹ, mặc cardigan sáng gọn gàng)".to_string(),
            ),
            (1, "male") => (
                "male",
                "CHỈ GIỌNG NAM người lớn tuổi (~64t, vai bố/ông trải nghiệm trực tiếp), trầm ấm chân tình; phân biệt rõ âm sắc với Vai #1 và chỉ nói trong cảnh riêng của Vai #2".to_string(),
                "Nam KOL AI chính #2 (bố/ông lớn tuổi ~64t, tóc muối tiêu phúc hậu, áo sơ mi dài tay/len gile ấm áp đang dùng thử sản phẩm)".to_string(),
            ),
            (1, _) => (
                "female",
                "CHỈ GIỌNG NỮ người lớn tuổi (~61t, vai mẹ/bà trải nghiệm trực tiếp), hiền hậu ấm áp; phân biệt rõ âm sắc với Vai #1 và chỉ nói trong cảnh riêng của Vai #2".to_string(),
                "Nữ KOL AI chính #2 (mẹ/bà lớn tuổi ~61t, tóc búi gọn điểm bạc hiền hậu, áo vải mềm ấm áp đang dùng thử sản phẩm)".to_string(),
            ),
            (_, "male") => (
                "male",
                format!("CHỈ GIỌNG NAM cao tuổi hiền hòa (~65t), nói rõ chữ; chỉ nói trong cảnh riêng của Vai #{}", index + 1),
                format!("Nam KOL AI chính #{} (ông/bố lớn tuổi ~65t tóc bạc nhẹ, ăn mặc giản dị ấm cúng ở nhà)", index + 1),
            ),
            _ => (
                "female",
                format!("CHỈ GIỌNG NỮ trung/cao tuổi dịu dàng (~58t), nói rõ chữ; chỉ nói trong cảnh riêng của Vai #{}", index + 1),
                format!("Nữ KOL AI chính #{} (mẹ/cô lớn tuổi ~58t gương mặt hiền lành, áo sáng màu nhã nhặn)", index + 1),
            ),
        };
    }

    let (male_ages, female_ages) = match age_group {
        TargetAgeGroup::YouthActive => (["~21t", "~24t", "~20t"], ["~20t", "~23t", "~25t"]),
        TargetAgeGroup::YoungFamily => (["~31t", "~29t", "~34t"], ["~28t", "~30t", "~33t"]),
        TargetAgeGroup::MatureDiverse | TargetAgeGroup::SeniorFamily => {
            (["~26t", "~35t", "~44t"], ["~25t", "~32t", "~42t"])
        }
    };
    let slot = index % 3;
    if gender == "male" {
        match slot {
            0 => (
                "male",
                "CHỈ GIỌNG NAM trầm ấm chắc khỏe, nói nhanh dứt khoát; tuyệt đối không dùng giọng nữ; chỉ nói trong cảnh riêng của Vai #1".to_string(),
                format!("Nam KOL AI chính #1 (nam {}, tóc ngắn gọn, áo polo/thể thao hoặc sơ mi tối màu cố định)", male_ages[0]),
            ),
            1 => (
                "male",
                "CHỈ GIỌNG NAM trung sáng trẻ trung năng lượng, nói nhanh rõ chữ; phân biệt rõ âm sắc với Vai #1 và chỉ nói trong cảnh riêng của Vai #2".to_string(),
                format!("Nam KOL AI chính #2 (nam {}, kiểu tóc gọn sáng sủa, áo thun/áo khoác trắng kem tương phản hẳn Vai #1)", male_ages[1]),
            ),
            _ => (
                "male",
                format!("CHỈ GIỌNG NAM khỏe khoắn dứt khoát, âm sắc cao-gọn hơn Vai #1; chỉ nói trong cảnh riêng của Vai #{}", index + 1),
                format!("Nam KOL AI chính #{} (nam {}, phong cách chín chắn/thực tế khác biệt hẳn các vai trước)", index + 1, male_ages[2]),
            ),
        }
    } else {
        match slot {
            0 => (
                "female",
                "CHỈ GIỌNG NỮ ấm áp rõ chữ, nói nhanh dứt khoát; tuyệt đối không dùng giọng nam; chỉ nói trong cảnh riêng của Vai #1".to_string(),
                format!("Nữ KOL AI chính #1 (nữ {}, tóc buông gọn, trang phục thanh lịch/năng động đúng ngách cố định)", female_ages[0]),
            ),
            1 => (
                "female",
                "CHỈ GIỌNG NỮ cao sáng năng lượng, phản ứng nhanh rõ chữ; khác hẳn âm sắc Vai #1 và chỉ nói trong cảnh riêng của Vai #2".to_string(),
                format!("Nữ KOL AI chính #2 (nữ {}, tóc buộc gọn tươi tắn, trang phục pastel sáng tương phản hẳn Vai #1)", female_ages[1]),
            ),
            _ => (
                "female",
                format!("CHỈ GIỌNG NỮ trong trẻo lanh lợi, nói nhanh rõ nhịp; chỉ nói trong cảnh riêng của Vai #{}", index + 1),
                format!("Nữ KOL AI chính #{} (nữ {}, tóc bob/buộc gọn tự nhiên, trang phục trung tính khác biệt hẳn các vai trước)", index + 1, female_ages[2]),
            ),
        }
    }
}

fn preset_pool_for(
    niche: &str,
    title: &str,
    description_text: &str,
    main_count: usize,
) -> Vec<&'static str> {
    let combined = format!("{} {}", title.to_lowercase(), description_text.to_lowercase());
    let has_specs = ["w", "mah", "kg", "cm", "công suất", "tải trọng", "chống nước", "thông số"]
        .iter()
        .any(|k| combined.contains(k));
    let mut pool: Vec<&'static str> = match niche {
        "furniture_storage" => {
            let mut v = vec!["durability_test", "realistic_in_use_no_box", "problem_solving", "before_after"];
            if main_count >= 2 {
                v.push("drama_skit");
            }
            v
        }
        "home_appliances" => vec!["realistic_in_use_no_box", "problem_solving", "expert_breakdown", "before_after"],
        "gardening_plants" => vec!["realistic_in_use_no_box", "problem_solving", "durability_test", "tips_and_tricks"],
        "tech_gadgets" => vec!["expert_breakdown", "durability_test", "realistic_in_use_no_box", "tips_and_tricks"],
        "beauty_cosmetics" => vec!["before_after", "luxury_aesthetic", "kol_trendy", "day_in_life"],
        "sports_fitness" => {
            let mut v = vec!["durability_test", "realistic_in_use_no_box", "before_after", "problem_solving"];
            if main_count >= 2 {
                v.push("drama_skit");
            }
            v
        }
        "fashion_apparel" => vec!["luxury_aesthetic", "kol_trendy", "day_in_life", "realistic_in_use_no_box"],
        "vehicles_tools" => vec!["durability_test", "realistic_in_use_no_box", "problem_solving", "expert_breakdown"],
        "food_beverage" => vec!["realistic", "kol_trendy", "day_in_life"],
        "mom_baby_toys" => vec!["day_in_life", "problem_solving", "tips_and_tricks"],
        _ => vec!["problem_solving", "realistic_in_use_no_box", "day_in_life"],
    };
    if detect_target_age_group(title, description_text, "") == TargetAgeGroup::SeniorFamily {
        pool.insert(0, "family_gift_care");
        if !pool.contains(&"day_in_life") {
            pool.push("day_in_life");
        }
    }
    if has_specs
        && !matches!(niche, "beauty_cosmetics" | "fashion_apparel" | "food_beverage")
        && !pool.contains(&"expert_breakdown")
    {
        pool.insert(0, "expert_breakdown");
    }
    pool
}

pub fn resolve_auto_preset_id(
    explicit: &str,
    niche: &str,
    title: &str,
    description_text: &str,
    voiceover: bool,
    main_count: usize,
    seed_str: &str,
) -> String {
    let trimmed = explicit.trim();
    if !trimmed.is_empty() && trimmed != "auto" {
        return trimmed.to_string();
    }
    if !voiceover {
        return "asmr_unboxing".to_string();
    }
    let pool = preset_pool_for(niche, title, description_text, main_count);
    let hash: usize = seed_str
        .bytes()
        .fold(0usize, |acc, b| acc.wrapping_mul(31).wrapping_add(b as usize));
    pool[hash % pool.len()].to_string()
}

fn resolve_auto_preset_with_rotation(
    explicit: &str,
    niche: &str,
    title: &str,
    description_text: &str,
    voiceover: bool,
    main_count: usize,
    seed_str: &str,
    previous_preset: &str,
) -> String {
    let trimmed = explicit.trim();
    if !trimmed.is_empty() && trimmed != "auto" {
        return trimmed.to_string();
    }
    if !voiceover {
        return "asmr_unboxing".to_string();
    }
    let chosen = resolve_auto_preset_id(
        explicit,
        niche,
        title,
        description_text,
        voiceover,
        main_count,
        seed_str,
    );
    if previous_preset.is_empty() || chosen != previous_preset {
        return chosen;
    }
    let pool = preset_pool_for(niche, title, description_text, main_count);
    if pool.len() <= 1 {
        return chosen;
    }
    if let Some(pos) = pool.iter().position(|p| *p == chosen) {
        return pool[(pos + 1) % pool.len()].to_string();
    }
    chosen
}

pub fn resolve_auto_crowd_extras(
    preset_id: &str,
    resolved_scene: &str,
    scene_extras: usize,
    is_factory: bool,
    pov: bool,
) -> usize {
    if is_factory {
        return scene_extras.max(12);
    }
    let lower = resolved_scene.to_lowercase();
    let is_private_room = [
        "phòng ngủ",
        "phòng tắm",
        "nhà tắm",
        "bàn trang điểm",
        "góc học",
        "bàn làm việc",
        "studio",
    ]
    .iter()
    .any(|w| lower.contains(w));
    if is_private_room {
        return 0;
    }
    let is_outdoor_public = [
        "sân vận động",
        "công viên",
        "quảng trường",
        "đường chạy",
        "stadium",
        "park",
        "square",
    ]
    .iter()
    .any(|w| lower.contains(w));
    if is_outdoor_public {
        return scene_extras.max(6);
    }
    match preset_id {
        "luxury_aesthetic" | "asmr_unboxing" => 0,
        "scarcity_fomo" => scene_extras.max(6),
        "drama_skit" | "heated_debate" | "kol_trendy" | "day_in_life" | "family_gift_care" => {
            if pov && scene_extras == 0 {
                0
            } else {
                scene_extras.max(4)
            }
        }
        _ => scene_extras,
    }
}

pub fn resolve_story_angle(seed: &str) -> (usize, &'static str) {
    const ANGLES: [&str; 8] = [
        "Bắt gặp tình huống bất ngờ đời thường rồi lật ngược định kiến bằng trải nghiệm thật",
        "Thử thách kiểm chứng thực tế cường độ cao ngay tại chỗ xem độ bền và hiệu quả",
        "Góc nhìn bạn thân chia sẻ kinh nghiệm thực tế sau khi tự tay sử dụng kỹ",
        "Đối chiếu thói quen/sai lầm hay gặp với cách xử lý gọn nhẹ bằng sản phẩm",
        "Mở cảnh trực tiếp ngay giữa lúc đang sử dụng dở (in-media-res) rồi giải thích điểm đáng tiền",
        "Phản biện một câu hỏi hoặc thắc mắc phổ biến của người mua bằng thao tác chứng minh",
        "Khai thác sâu một chi tiết thiết kế hoặc công năng ít người để ý nhưng tạo khác biệt lớn",
        "Nhật ký một khoảnh khắc sử dụng thực chiến (trước – trong – sau một lượt trải nghiệm)",
    ];
    let hash = seed
        .bytes()
        .fold(0usize, |acc, b| acc.wrapping_mul(131).wrapping_add(b as usize));
    let idx = hash % ANGLES.len();
    (idx + 1, ANGLES[idx])
}

pub fn build(p: &Value) -> Result<Value> {
    let mut i = if p["creativeInput"].is_object() {
        p["creativeInput"].clone()
    } else {
        p.clone()
    };
    for key in [
        "title",
        "presetId",
        "duration",
        "aspectRatio",
        "resolution",
        "language",
        "voiceover",
        "customSetting",
        "characterMode",
        "mainKolCount",
        "aiGenderMix",
        "characterLabels",
        "bgmGenre",
        "duckVolume",
        "variationSeed",
        "previousPresetId",
        "niche",
        "description",
        "attributes",
        "cameraFocus",
        "povPercent",
        "adReady",
    ] {
        if !p[key].is_null() {
            i[key] = p[key].clone();
        }
    }
    let title = short(text(&i, "title", text(p, "productTitle", "")), 240);
    if title.is_empty() {
        bail!("Thiếu tên sản phẩm");
    }
    let refs = p["referenceImages"].as_array();
    let characters = refs
        .map(|r| r.iter().filter(|r| r["role"] == "character").count())
        .unwrap_or_else(|| {
            i["characterImages"]
                .as_array()
                .map_or(i["referenceCast"].as_u64().unwrap_or(0) as usize, Vec::len)
        });
    let products = refs
        .map(|r| r.iter().filter(|r| r["role"] == "product").count())
        .unwrap_or_else(|| i["productImages"].as_array().map_or(0, Vec::len));
    if refs.is_some()
        && i["referenceCast"]
            .as_u64()
            .is_some_and(|n| n as usize != characters)
    {
        bail!("Có ảnh KOL không tải được; giữ đủ ảnh trước khi tạo");
    }
    if products == 0 {
        bail!("Chọn ít nhất một ảnh sản phẩm");
    }
    if characters + products > 8 {
        bail!("Tối đa 8 ảnh; giữ đủ ảnh KOL và giảm ảnh sản phẩm");
    }
    let pov = i["pov"] == true || p["povPercent"] == 100 || i["povPercent"] == 100 || p["cameraFocus"] == "pov" || i["cameraFocus"] == "pov";
    let camera_focus = if pov {
        "pov".to_string()
    } else {
        match text(&i, "cameraFocus", text(p, "cameraFocus", "balanced")) {
            v @ ("balanced" | "kol" | "pov") => v.to_string(),
            _ => "balanced".to_string(),
        }
    };
    let pov_percent = i["povPercent"]
        .as_i64()
        .or_else(|| p["povPercent"].as_i64())
        .unwrap_or(match camera_focus.as_str() {
            "pov" => 100,
            "balanced" => 75,
            _ => 20,
        })
        .clamp(0, 100);
    let mode = crate::dialogue::character_mode(text(&i, "characterMode", ""), characters, pov)?;
    if pov && characters != 0 {
        bail!("POV không dùng ảnh KOL; bỏ ảnh khuôn mặt trước khi tạo");
    }
    let raw_preset = text(&i, "presetId", "auto");
    let raw_niche_choice = text(&i, "niche", "auto");
    let effective_niche = if raw_niche_choice == "auto" {
        crate::engine::detect_product_niche(&title)
    } else {
        raw_niche_choice
    };
    let preset_voiceover = i["voiceover"].as_bool().unwrap_or(true);
    let preliminary_main = if pov {
        0
    } else if characters > 0 {
        characters
    } else {
        i["mainKolCount"].as_u64().map(|n| n.clamp(0, 3) as usize).unwrap_or(2)
    };
    let variation_seed = short(
        text(
            &i,
            "variationSeed",
            text(p, "variationSeed", ""),
        ),
        64,
    );
    let previous_preset = short(
        text(
            &i,
            "previousPresetId",
            text(p, "previousPresetId", ""),
        ),
        64,
    );
    let seed_full = if variation_seed.is_empty() {
        format!("{title}{}", text(p, "rowId", ""))
    } else {
        format!("{title}|{}|{variation_seed}", text(p, "rowId", ""))
    };
    let is_auto_preset = raw_preset.is_empty() || raw_preset == "auto";
    let preset_id = resolve_auto_preset_with_rotation(
        raw_preset,
        effective_niche,
        &title,
        text(&i, "description", ""),
        preset_voiceover,
        preliminary_main,
        &seed_full,
        &previous_preset,
    );
    let presets: Value = serde_json::from_str(include_str!("../ui/src/lib/creative-presets.json"))?;
    let preset = presets
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["id"] == preset_id)
        .context("Phong cách không hợp lệ")?;
    let seconds = text(&i, "duration", "30s")
        .trim_end_matches('s')
        .parse::<u64>()
        .context("Thời lượng không hợp lệ")?;
    if !(5..=60).contains(&seconds) {
        bail!("Thời lượng cần nằm trong 5–60 giây");
    }
    let density = text(&i, "density", "auto");
    if !["auto", "custom"].contains(&density) {
        bail!("Mật độ nhóm không hợp lệ");
    }
    let setting = short(text(&i, "customSetting", ""), 1000);
    let niche = effective_niche;
    let is_factory = ["kho", "xưởng", "nhà máy", "warehouse", "factory", "workshop"]
        .iter()
        .any(|word| {
            setting
                .to_lowercase()
                .split(|c: char| !c.is_alphabetic())
                .any(|part| part == *word)
        });
    let (auto_scene_desc, mut extras, mut copies) = crate::creative::auto_scene(&setting, niche);
    if is_factory {
        extras = extras.max(12);
        copies = copies.max(20);
    }
    let resolved_scene = if !setting.is_empty() {
        setting.clone()
    } else if preset_id == "scarcity_fomo" {
        format!("{auto_scene_desc} Bố trí thêm các kiện/lô sản phẩm cùng mẫu xếp gọn phía sau tạo cảm giác lô hàng sắp hết.")
    } else {
        auto_scene_desc
    };
    let ai_gender_mix = match text(&i, "aiGenderMix", "mixed") {
        v @ ("auto" | "male" | "female" | "mixed") => v,
        _ => "mixed",
    };
    let explicit_main_kol = i["mainKolCount"].as_u64().map(|n| n.clamp(0, 3) as usize);
    let main_kol_count = if pov {
        0
    } else if characters > 0 {
        characters
    } else {
        explicit_main_kol.unwrap_or(3)
    };
    let effective_main_cast = if pov {
        0
    } else if characters > 0 {
        characters
    } else {
        explicit_main_kol.unwrap_or(2)
    };
    let no_face = pov || effective_main_cast == 0;
    let default_support = if no_face || characters > 0 {
        0
    } else {
        main_kol_count.saturating_sub(1)
    };
    let supporting = if density == "custom" {
        crate::creative::bounded(&i, "supportingCast", default_support, 10)?
    } else {
        default_support
    };
    let background = if density == "custom" {
        crate::creative::bounded(&i, "backgroundExtras", extras, 20)?
    } else {
        resolve_auto_crowd_extras(&preset_id, &resolved_scene, extras, is_factory, no_face)
    };
    let background = if is_factory {
        background.max(12)
    } else {
        background
    };
    let copies = if density == "custom" {
        crate::creative::bounded(&i, "productCopies", copies, 30)?.max(1)
    } else {
        copies
    };
    let copies = if is_factory { copies.max(20) } else { copies };
    let voiceover = i["voiceover"].as_bool().unwrap_or(true) && preset["silent"] != true;
    let language = short(text(&i, "language", "vi"), 16);
    let facts: Vec<_> = i["attributes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| {
            let name = short(text(a, "name", ""), 80);
            let value = short(text(a, "value", ""), 180);
            (!name.is_empty() && !value.is_empty() && !name.to_lowercase().contains("địa chỉ"))
                .then_some(json!({"name":name,"value":value}))
        })
        .take(16)
        .collect();
    if text(&i, "notes", "").chars().count() > 6000 {
        bail!("Ghi chú quá dài; rút gọn dưới 6000 ký tự");
    }
    let notes = text(&i, "notes", "").trim();
    let char_labels: Vec<String> = i["characterLabels"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|v| short(v.as_str().unwrap_or(""), 120))
                .collect()
        })
        .unwrap_or_default();
    let lead = if characters > 0 { "kol_1" } else { "lead" };
    let target_age_group = detect_target_age_group(&title, text(&i, "description", ""), &preset_id);
    let mut cast = vec![];
    for index in 0..characters.max(1) + supporting {
        let reference = index < characters;
        let role = if reference {
            format!("kol_{}", index + 1)
        } else if characters == 0 && index == 0 {
            "lead".into()
        } else {
            format!(
                "support_{}",
                if characters == 0 {
                    index
                } else {
                    index - characters + 1
                }
            )
        };
        let raw_label = char_labels.get(index).map(String::as_str).unwrap_or("");
        let ref_gender = if reference { infer_kol_gender(raw_label) } else { None };
        let (speaker_gender, voice, label) = if no_face && index == 0 {
            let role_label = if pov {
                "Người trải nghiệm góc nhìn thứ 1 (POV 0 KOL lộ mặt — đứng sau máy quay, nhìn từ tầm mắt xuống 2 tay thao tác sản phẩm)"
            } else {
                "Người giới thiệu đứng cạnh khung hình (0 KOL lộ mặt — góc máy đặt tự do trước sản phẩm chính & đưa tay vào khung hình thao tác)"
            };
            if voiceover {
                let g = match ai_gender_mix {
                    "female" => "female",
                    _ => "male",
                };
                (
                    g,
                    if g == "female" {
                        "CHỈ GIỌNG NỮ tự nhiên rõ chữ đứng sát máy quay thuyết minh review sản phẩm (0 KOL lộ mặt)".to_string()
                    } else {
                        "CHỈ GIỌNG NAM trầm ấm rõ chữ đứng sát máy quay thuyết minh review sản phẩm (0 KOL lộ mặt)".to_string()
                    },
                    role_label.to_string(),
                )
            } else {
                (
                    "silent",
                    "Im lặng tuyệt đối; không mở miệng nói, chỉ đưa tay vào khung hình thao tác sản phẩm".to_string(),
                    if pov {
                        "Đôi tay góc nhìn thứ 1 POV (0 KOL lộ mặt)".to_string()
                    } else {
                        "Bàn tay thao tác sản phẩm (0 KOL lộ mặt)".to_string()
                    },
                )
            }
        } else if !voiceover || (!reference && index >= effective_main_cast) {
            (
                "silent",
                "Im lặng tuyệt đối; không mở miệng nói, chỉ thao tác hoặc phản ứng không lời".to_string(),
                if reference {
                    format!("Đúng nhân vật trong ảnh character_kol{}", index + 1)
                } else {
                    "Bạn diễn AI làm phụ".to_string()
                },
            )
        } else if reference {
            let idx = index + 1;
            let tag = if raw_label.is_empty() {
                String::new()
            } else {
                format!(" ({raw_label})")
            };
            match ref_gender {
                Some("male") => (
                    "male",
                    format!("CHỈ GIỌNG NAM trầm rõ đúng khuôn mặt nam trong ảnh character_kol{idx}; giữ cố định 100% toàn video, tuyệt đối không đổi sang giọng nữ; chỉ nói trong cảnh riêng của mình"),
                    format!("Nam KOL tham chiếu #{idx}{tag} — đúng khuôn mặt & ngoại hình ảnh character_kol{idx}"),
                ),
                Some("female") => (
                    "female",
                    format!("CHỈ GIỌNG NỮ cao sáng rõ đúng khuôn mặt nữ trong ảnh character_kol{idx}; giữ cố định 100% toàn video, tuyệt đối không đổi sang giọng nam; chỉ nói trong cảnh riêng của mình"),
                    format!("Nữ KOL tham chiếu #{idx}{tag} — đúng khuôn mặt & ngoại hình ảnh character_kol{idx}"),
                ),
                _ => (
                    "match_reference_face",
                    format!("Quan sát giới tính thật của khuôn mặt trong ảnh character_kol{idx}: ảnh nam BẮT BUỘC 100% giọng nam, ảnh nữ BẮT BUỘC 100% giọng nữ; khóa đúng 1 giọng xuyên video và chỉ nói trong cảnh riêng của mình"),
                    format!("KOL tham chiếu #{idx}{tag} — đúng khuôn mặt ảnh character_kol{idx}"),
                ),
            }
        } else {
            ai_cast_profile(index, ai_gender_mix, target_age_group, effective_main_cast)
        };
        cast.push(json!({"id":role,"referenceIndex":if reference{json!(index+1)}else{Value::Null},"speakerGender":speaker_gender,"character":label,"voice":voice}));
    }
    let reserve = if seconds <= 15 { 3 } else { 6 };
    let framing = if no_face {
        "offscreen"
    } else if voiceover && effective_main_cast > 1 {
        "one_speaker_per_clip"
    } else {
        "single_speaker"
    };
    let unison_allowed = voiceover && !no_face && effective_main_cast >= 2;
    let speech = json!({"enabled":voiceover,"framing":framing,"unisonCtaOptional":unison_allowed,"basePace":1.28,"paceWhenLong":[1.25,1.35],"maxPace":1.38,"instruction":"Nhịp nói nhanh, năng lượng, tự nhiên như người thật trò chuyện trên TikTok/Reels (~1,25x–1,35x ngay từ giây 0). LINH HOẠT MẤP MÁY MÔI & VOICEOVER ĐÈ CẢNH TẬP/DÙNG THẬT: ưu tiên KOL nói trực diện khớp miệng ở đoạn mở đầu & đoạn chốt cuối; riêng cảnh giữa (demo thực chiến/tập luyện/lao động nặng) hãy để nhân vật tập trung sử dụng sản phẩm thật hết công suất (như quỳ lăn con lăn tập bụng, chạy trực tiếp trên máy chạy bộ, cọ rửa, test tải nặng) trong khi giọng review vẫn đọc tiếp liền mạch ở lớp âm thanh (voiceover đè) mà KHÔNG bắt KOL mấp máy môi liên tục. MẠCH THOẠI LIỀN HƠI GIỮA CÁC CẢNH: viết trọn mạch câu chuyện trước rồi mới ngắt cảnh — câu mở Cảnh 2 phải nối trực tiếp ý/câu hỏi ở cuối Cảnh 1, Cảnh 3 chốt thêm 1 điểm ưng mới rồi rẽ mượt vào lời rủ xem link, tuyệt đối KHÔNG chào lại hay giới thiệu lại sản phẩm từ đầu ở từng cảnh. CHỐNG LẶP TỪ & LẶP SỐ: không lặp nguyên cụm tên sản phẩm dài giữa các cảnh (từ Cảnh 2 gọi ngắn gọn là 'mẫu này / bộ này / nó'), không nhai lại cùng tính từ sáo rỗng ('cực kỳ / siêu đỉnh / tuyệt vời / nhà nào cũng nên có'), cả video chỉ nêu tối đa 1–2 con số đắt giá và mỗi số chỉ đọc ĐÚNG 1 LẦN. CHUẨN PHÁT ÂM ANH–VIỆT, KÝ HIỆU ĐIỆN & SỐ LỚN: từ mượn và ký hiệu điện/điện tử đọc trơn theo phát âm Việt tự nhiên (LED→lét, Noel→nô en, W/Watt/Wath→oát, V/Volt/Von→vôn, A/Amp/Ampe→am pe, mA→mi li am pe, mAh→mi li am pe giờ, Hz→héc, Ω/Ohm→ôm, DC→đê xê, AC→a xê, USB→u ét bê, RGB→rờ gờ bê, WiFi→oai phai, Bluetooth→bờ lu tút), KHÔNG đánh vần chữ cái rời; số hàng trăm/hàng nghìn/hàng trăm nghìn phải viết thành chữ tiếng Việt trọn vẹn (năm trăm, hai mươi nghìn, một trăm nghìn), không đọc thừa chữ hoặc lặp số. Các cảnh mở & thử nghiệm mỗi cảnh tối đa 1 người nói (các KOL khác đứng cùng phải khép kín môi), riêng cảnh cuối (nếu >=2 KOL) có thể 1 người chốt hoặc cả nhóm đồng thanh nói chung 1 câu CTA thật ngắn 5–8 chữ hòa giọng nam+nữ; phát âm tiếng Việt rõ chữ; không tăng tốc file video sau render."});
    let ending_goal = if preset_id == "scarcity_fomo" {
        if unison_allowed {
            "Muse tự viết 1 câu chốt đời thường mang tinh thần khan hiếm (hàng về ít / mẫu hot sắp hết), nối mượt từ lời nhận xét trước đó sang rủ xem link bên dưới (gần gũi như kiểu: 'Đợt này hàng về ít lắm, ai ưng bấm link bên dưới xem liền kẻo hết mẫu nha'). Cảnh cuối có thể để 1 KOL nói tự nhiên hoặc cả nhóm 2–3 KOL cùng nhìn camera ĐỒNG THANH hô ngắn gọn 5–8 chữ hòa giọng nam+nữ (kiểu như 'Bấm link dưới xem liền nha!'). CẤM tuyệt đối văn phong thông báo cứng nhắc ('mời xem sản phẩm ở link đính kèm', 'chọn mẫu phù hợp', 'nhanh tay đặt hàng'), KHÔNG bịa giá tiền fake hay % giảm giá ảo; nói trọn âm cuối rồi giữ hình 0,5–1 giây."
        } else {
            "Muse tự viết 1 câu chốt đời thường mang tinh thần khan hiếm (hàng về ít / mẫu hot sắp hết), nối mượt từ câu nhận xét cuối sang rủ xem link bên dưới (gần gũi như bạn bè chỉ nhau, ví dụ tinh thần: 'Lô này còn ít thôi, ai cần bấm link dưới xem sớm kẻo hết nha'). CẤM văn phong thông báo cứng nhắc ('mời xem sản phẩm ở link đính kèm', 'chọn mẫu phù hợp'), KHÔNG bịa giá tiền fake hay % giảm giá ảo. Nếu có thoại, nói trọn câu và âm cuối rồi giữ hình 0,5–1 giây."
        }
    } else if unison_allowed {
        "Muse tự viết 1 câu rủ xem sản phẩm thật tự nhiên, đời thường như người review thật trên TikTok/Reels, nối mượt ngay sau lời khen ở Cảnh 3 (ví dụ tinh thần: 'Link mình gắn ngay bên dưới nha, mọi người bấm vào xem thêm mẫu hợp ý nhé'). Ở cảnh cuối có thể chọn 1 trong 2 kiểu tự nhiên (không bắt buộc): (1) 1 KOL nói trọn câu CTA còn các KOL khác đứng cạnh gật đầu/👍 giữ môi khép kín, HOẶC (2) tất cả 2–3 KOL cùng đứng cạnh sản phẩm nhìn camera ĐỒNG THANH nói chung 1 câu CTA thật ngắn 5–8 chữ dễ hòa nhịp (kiểu như 'Bấm link dưới xem thử nha!' — hòa giọng nam & nữ cùng lúc). CẤM văn phong cứng nhắc kiểu thông báo ('mời xem sản phẩm ở link đính kèm', 'chọn mẫu phù hợp', 'quý khách'), không bịa giá/ưu đãi; giữ hình thêm 0,5–1 giây sau âm cuối."
    } else {
        "Muse tự viết 1 câu rủ xem sản phẩm thật tự nhiên, đời thường như bạn bè chia sẻ trên TikTok/Reels, nối tiếp mượt mà ngay sau trải nghiệm vừa rồi (ví dụ tinh thần: 'Mình để sẵn link ngay bên dưới, ai đang tìm loại này bấm vô xem thử nha'). Không nói cụt 'Xem sản phẩm'; CẤM văn phong cứng nhắc kiểu thông báo/telesales ('mời xem sản phẩm ở link đính kèm', 'chọn mẫu phù hợp', 'hãy nhanh tay đặt hàng'); không bịa giá, ưu đãi hay khan hiếm giả. Nếu có thoại, nói trọn câu và âm tiết cuối rồi giữ hình 0,5–1 giây."
    };
    let ending = json!({"speaker":lead,"mode":if voiceover{"spoken"}else{"visual"},"reserveSeconds":reserve,"startBySeconds":seconds.saturating_sub(reserve),"tailHoldSeconds":0.75,"goal":ending_goal});
    let identity = json!({"mode":if pov{"pov"}else{"direct_reference"},"anchorImages":if no_face{0}else{characters},"source":if characters>0{"reference"}else{"generated"},"reuse":"Dùng trực tiếp ảnh character_kol* và product_p* cho mọi cảnh quay để giữ đúng khuôn mặt, tóc, trang phục và mẫu sản phẩm mà không tốn bước tạo ảnh chuẩn trung gian."});
    let pronunciation = build_pronunciation_guide(&title, &facts, text(&i, "description", ""), &language);
    let bgm_genre = short(text(&i, "bgmGenre", "auto"), 32);
    let raw_duck = i["duckVolume"].as_f64().unwrap_or(if voiceover { 0.2 } else { 0.35 });
    let bgm_volume_pct = if bgm_genre == "off" {
        0
    } else {
        (raw_duck * 100.0).round().clamp(0.0, 60.0) as u64
    };
    let bgm_desc = if bgm_volume_pct == 0 {
        None
    } else {
        crate::engine::resolve_bgm_description(
            &bgm_genre,
            &format!("{title} {resolved_scene}"),
            effective_niche,
            &resolved_scene,
            &preset_id,
            voiceover,
        )
    };
    let ad_ready = i["adReady"]
        .as_bool()
        .unwrap_or_else(|| p["adReady"].as_bool().unwrap_or(true));
    let bgm = json!({
        "genre": if bgm_volume_pct == 0 { "off".to_string() } else { bgm_genre },
        "volumePercent": bgm_volume_pct,
        "description": bgm_desc,
    });
    let effective_seed = if variation_seed.is_empty() {
        format!("{title}|{}|{preset_id}", text(p, "rowId", ""))
    } else {
        variation_seed.clone()
    };
    let (angle_idx, story_angle) = resolve_story_angle(&effective_seed);
    let variation = json!({
        "seed": effective_seed,
        "angleIndex": angle_idx,
        "storyAngle": story_angle,
    });
    Ok(
        json!({"version":1,"adReady":ad_ready,"product":{"title":title,"description":description(text(&i,"description","")),"facts":facts,"images":products},"characterMode":mode,"mainKolCount":effective_main_cast,"aiGenderMix":ai_gender_mix,"targetAgeGroup":match target_age_group { TargetAgeGroup::SeniorFamily => "senior_family", TargetAgeGroup::YoungFamily => "young_family", TargetAgeGroup::YouthActive => "youth_active", TargetAgeGroup::MatureDiverse => "mature_diverse" },"referenceCast":characters,"supportingCast":supporting,"backgroundExtras":background,"productCopies":copies,"isFactory":is_factory,"pov":pov,"cameraFocus":camera_focus,"povPercent":pov_percent,"voiceover":voiceover,"duration":seconds,"aspectRatio":text(&i,"aspectRatio","9:16"),"resolution":text(&i,"resolution","1080p"),"language":language,"presetId":preset_id,"autoPreset":is_auto_preset,"presetName":preset["name"],"direction":preset["prompt"],"sourceSetting":setting,"scene":resolved_scene,"density":density,"notes":notes,"cast":cast,"ending":ending,"speech":speech,"identity":identity,"bgm":bgm,"variation":variation,"pronunciationGuide":pronunciation,"unboxing":preset["unboxing"]}),
    )
}
fn build_pronunciation_guide(
    title: &str,
    facts: &[Value],
    desc: &str,
    language: &str,
) -> Vec<Value> {
    if language != "vi" {
        return vec![];
    }
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut push_pair = |raw: &str| {
        let trimmed = raw
            .trim()
            .trim_matches(|c: char| matches!(c, ',' | ';' | ':' | '.' | '!' | '?' | '(' | ')' | '[' | ']'));
        if trimmed.is_empty() || out.len() >= 16 {
            return;
        }
        let spoken = crate::speech::vietnamese(trimmed);
        if spoken == trimmed {
            return;
        }
        let key = trimmed.to_lowercase();
        if seen.insert(key) {
            out.push(json!({"text": trimmed, "spoken": spoken}));
        }
    };
    for f in facts {
        push_pair(text(f, "value", ""));
    }
    let combined = format!("{title} {desc}");
    let words: Vec<&str> = combined.split_whitespace().collect();
    let mut skip_next = false;
    for idx in 0..words.len() {
        if skip_next {
            skip_next = false;
            continue;
        }
        let w0 = words[idx].trim_matches(|c: char| matches!(c, ',' | ';' | ':' | '.' | '!' | '?' | '(' | ')' | '[' | ']'));
        if w0.is_empty() {
            continue;
        }
        if idx + 1 < words.len() {
            let w1 = words[idx + 1].trim_matches(|c: char| matches!(c, ',' | ';' | ':' | '.' | '!' | '?' | '(' | ')' | '[' | ']'));
            let is_num = w0.chars().next().is_some_and(|c| c.is_ascii_digit());
            let pair = format!("{w0} {w1}");
            let pair_spoken = crate::speech::vietnamese(&pair);
            let w0_spoken = crate::speech::vietnamese(w0);
            let w1_spoken = crate::speech::vietnamese(w1);
            if (is_num && w1_spoken != w1)
                || (w0.eq_ignore_ascii_case("type") && w1.eq_ignore_ascii_case("c") && pair_spoken != pair)
            {
                if pair_spoken != pair && w0_spoken != pair_spoken {
                    push_pair(&pair);
                    skip_next = true;
                    continue;
                }
            }
        }
        let has_alpha = w0.chars().any(|c| c.is_ascii_alphabetic() || c == 'Ω' || c == '%');
        let is_big_num = w0.replace(['.', ','], "").parse::<u64>().is_ok_and(|n| n >= 100);
        if has_alpha || is_big_num || w0.contains('.') || w0.contains(',') {
            push_pair(w0);
        }
    }
    out
}

pub fn prompt(b: &Value) -> String {
    let seconds = b["duration"].as_u64().unwrap_or(30);
    let main_count = b["mainKolCount"].as_u64().unwrap_or_else(|| {
        b["referenceCast"]
            .as_u64()
            .unwrap_or(1)
            .max(1)
    });
    let extras = b["backgroundExtras"].as_u64().unwrap_or(0);
    let copies = b["productCopies"].as_u64().unwrap_or(1);
    let is_factory = b["isFactory"] == true || ["kho", "xưởng", "nhà máy", "warehouse", "factory"]
        .iter()
        .any(|w| text(b, "scene", "").to_lowercase().contains(w));
    let is_pov = b["pov"] == true;
    let no_face = is_pov || main_count == 0;
    let solo = !no_face && main_count <= 1;
    let scenes = if b["voiceover"] == true && !no_face && main_count >= 2 {
        if seconds <= 15 {
            main_count.clamp(2, 3)
        } else {
            (seconds / 10).clamp(main_count.min(3), 3)
        }
    } else if seconds <= 15 {
        2
    } else {
        (seconds / 10).clamp(2, 3)
    };

    let is_vi = text(b, "language", "vi") == "vi";
    let vi_phonetic_rule = if is_vi {
        " CHUẨN PHÁT ÂM ANH–VIỆT, KÝ HIỆU ĐIỆN & SỐ LỚN: Từ mượn & ký hiệu điện/điện tử PHẢI đọc trơn theo phát âm Việt tự nhiên (tuyệt đối KHÔNG đánh vần chữ cái rời hay đọc kiểu nửa Anh nửa Việt): LED→lét (đèn lét), Noel→nô en, W/Watt/Wath→oát, kW→ki lô oát, V/Volt/Von→vôn, A/Amp/Ampe→am pe, mA→mi li am pe, mAh→mi li am pe giờ, Hz→héc, Ω/Ohm→ôm, DC→đê xê, AC→a xê, USB→u ét bê, RGB→rờ gờ bê, WiFi→oai phai, Bluetooth→bờ lu tút. Mọi con số hàng trăm (300, 500), hàng nghìn (1.500, 20.000), hàng trăm nghìn (100.000, 350.000) trong lời thoại PHẢI viết bằng chữ tiếng Việt hoàn chỉnh (năm trăm, hai mươi nghìn, một trăm nghìn) theo bảng Gợi ý phát âm — KHÔNG để chữ số có dấu chấm '.' thô vào lời đọc, KHÔNG thêm chữ 'không trăm' thừa ở số tròn trăm nghìn, KHÔNG đọc cả số lẫn chữ cùng lúc, và cả video chỉ chọn tối đa 1–2 số đắt giá, mỗi số đọc ĐÚNG 1 LẦN duy nhất (cấm lặp lại số ở cảnh khác)."
    } else {
        ""
    };
    let dialogue_flow_rule = format!(
        "MẠCH THOẠI LIỀN HƠI & CHỐNG LẶP TỪ: Viết lời thoại cả video thành một câu chuyện nối tiếp tự nhiên trước khi chia cảnh — Cảnh 1 gợi vấn đề/điểm tò mò, Cảnh 2 đáp thẳng hoặc chứng minh tiếp ý Cảnh 1 (tuyệt đối không chào lại hay đọc lại tên sản phẩm dài từ đầu; dùng 'mẫu này / bộ này / nó'), Cảnh 3 chốt 1 cảm nhận mới (không lặp ý hay tính từ sáo rỗng 'siêu đỉnh/cực kỳ/tuyệt vời/nhà nào cũng nên có' đã dùng trước đó) rồi rẽ mượt vào 1 câu rủ bấm link tự nhiên như bạn bè chia sẻ (CẤM giọng thông báo kiểu 'mời xem sản phẩm ở link đính kèm' hay 'chọn mẫu phù hợp').{vi_phonetic_rule}"
    );
    let ad_ready = b["adReady"].as_bool().unwrap_or(true);
    let bgm_pct = b["bgm"]["volumePercent"].as_u64().unwrap_or(if b["voiceover"] == true { 20 } else { 35 });
    let bgm_desc = text(&b["bgm"], "description", "");
    let bgm_rule = if b["bgm"]["genre"] == "off" || bgm_pct == 0 || bgm_desc.is_empty() {
        "TẮT NHẠC NỀN 100%: Tuyệt đối KHÔNG chèn nhạc nền; chỉ giữ giọng nói rõ nét và âm thanh thao tác thật của sản phẩm.".to_string()
    } else if b["voiceover"] == true {
        format!("NHẠC NỀN THUẦN NHẠC CỤ KHÔNG LỜI PHÙ HỢP BỐI CẢNH ({bgm_desc}) — ÂM LƯỢNG NHẸ ~{bgm_pct}%: Chỉ dùng hòa âm nhạc cụ không lời (TUYỆT ĐỐI KHÔNG tiếng hát, KHÔNG ngân nga ca từ, KHÔNG mô phỏng giai điệu bài hát bản quyền để an toàn Meta Rights Manager / Facebook Partnership Ads), chỉnh nhỏ dịu ~{bgm_pct}% dưới giọng nói để thoại nổi bật 100%.")
    } else {
        format!("NHẠC NỀN THUẦN NHẠC CỤ KHÔNG LỜI PHÙ HỢP BỐI CẢNH ({bgm_desc}) — ÂM LƯỢNG ~{bgm_pct}%: Chỉ dùng hòa âm nhạc cụ không lời (TUYỆT ĐỐI KHÔNG tiếng hát, KHÔNG lời ca, KHÔNG mô phỏng giai điệu bản quyền để an toàn Meta Rights Manager / Facebook Partnership Ads), giữ êm dịu ~{bgm_pct}% tôn âm thanh thao tác thật.")
    };
    let ad_compliance_rule = if ad_ready {
        format!("\n          {}", crate::engine::meta_ads_compliance_prompt(true).replace('\n', "\n          "))
    } else {
        String::new()
    };
    let camera_focus = text(b, "cameraFocus", "balanced");
    let pov_percent = b["povPercent"].as_i64().unwrap_or(if is_pov { 100 } else { 75 });
    let product_first_action = !no_face && (camera_focus == "balanced" || pov_percent >= 40);
    let action_voiceover_rule = if product_first_action {
        "ƯU TIÊN THỰC HÀNH THẬT · VỪA LÀM VỪA NÓI & LINH HOẠT THOẠI ĐÈ KHÔNG CẦN MẤP MÁY MÔI (PRODUCT-FIRST ACTION DEMO): Trong phần lớn video, KOL đứng/cúi ở góc trung cảnh nghiêng 3/4 bên cạnh sản phẩm — MẮT NHÌN VÀO SẢN PHẨM ĐANG LÀM và VỪA THAO TÁC THẬT VỪA NÓI TỰ NHIÊN (ví dụ: bếp củi → cúi chụm củi nhóm lửa; con lăn tập bụng → quỳ thảm lăn kéo bụng nhiều nhịp thật; máy chạy bộ → bước lên băng tải chạy bộ thật chứ KHÔNG đứng cạnh nói suông; dụng cụ/máy móc → vặn kiểm tra, thao tác hết công suất), chỉ quay/liếc ngắn về ống kính rất ít (~1–2 giây lúc mở hoặc chốt CTA) — KHÔNG chĩa sát mặt selfie; ở các nhịp vận động nặng dùng voiceover đè mượt mà không ép mấp máy môi liên tục."
    } else {
        "ƯU TIÊN THỰC HÀNH THẬT & LINH HOẠT THOẠI ĐÈ KHÔNG CẦN MẤP MÁY MÔI: Giữ KOL nói ở góc trung/toàn cảnh thấy rõ trọn sản phẩm (KHÔNG chĩa sát mặt selfie); riêng cảnh giữa (demo thực chiến — chiếm phần lớn thời lượng), hãy để KOL thực sự SỬ DỤNG / TẬP LUYỆN / VẬN HÀNH SẢN PHẨM LIÊN TỤC ĐÚNG BẢN CHẤT (ví dụ: con lăn tập bụng → quỳ thảm lăn kéo bụng nhiều nhịp thật; máy chạy bộ → bước lên băng tải chạy bộ thật chứ KHÔNG đứng cạnh nói suông; dụng cụ/máy móc/nội thất → thao tác mạnh, test tải, lắp đặt thực tế), giữ giọng review chạy đè tự nhiên trên lớp tiếng (voiceover) trong khi miệng nhân vật trên hình cứ mím môi gồng sức, thở nhịp đều hoặc cười tập trung — KHÔNG ép phải quay mặt mấp máy môi suốt video."
    };
    let audio = if b["voiceover"] == true {
        if is_pov {
            format!("POV GÓC NHÌN THỨ 1 (0 KOL LỘ MẶT · TẦM MẮT XUỐNG ĐÔI TAY · ~1,25x–1,35x): Mở lời ngay từ giây 0. Đặt máy ngang tầm mắt người trải nghiệm nhìn thẳng xuống 2 bàn tay đang cầm/mở/test trực tiếp sản phẩm; giữ 1 giọng duy nhất thuyết minh tự nhiên xuyên suốt (hỗ trợ diễn viên phụ sinh hoạt im lặng ở hậu cảnh nếu có). {dialogue_flow_rule} Phát âm tiếng Việt rõ chữ; kết bằng 1 câu rủ xem link bên dưới thật tự nhiên rồi giữ hình 0,5s sau âm cuối; tuyệt đối không tua nhanh file video sau render. {bgm_rule}")
        } else if no_face {
            format!("0 KOL LỘ MẶT · GÓC MÁY TỰ DO & THUYẾT MINH CẠNH KHUNG HÌNH (~1,25x–1,35x): Mở lời ngay từ giây 0. Máy quay đặt tự do (trên bàn, mặt sàn, toàn cảnh công viên/sân vận động/quảng trường) tôn trọn sản phẩm làm nhân vật chính; giữ 1 giọng người giới thiệu duy nhất đứng sát cạnh máy quay nói tự nhiên và đưa tay/cẳng tay vào khung hình test thật sản phẩm (hỗ trợ diễn viên phụ sinh hoạt im lặng ở hậu cảnh nếu có). {dialogue_flow_rule} Phát âm tiếng Việt rõ chữ; kết bằng 1 câu rủ xem link bên dưới thật tự nhiên rồi giữ hình 0,5s sau âm cuối; tuyệt đối không tua nhanh file video sau render. {bgm_rule}")
        } else if solo {
            format!("ĐỘC DIỄN 1 KOL CHÍNH · NÓI NHANH NĂNG LƯỢNG (~1,25x–1,35x): Mở lời ngay từ giây 0 bằng câu hook gọn trúng thẳng công dụng/vấn đề của sản phẩm. Chỉ DUY NHẤT 1 KOL chính kể liền mạch một hơi không ngập ngừng hay ngắt ý rời rạc; KHÔNG tự thêm bạn diễn nói xen. {action_voiceover_rule} {dialogue_flow_rule} Khớp miệng tự nhiên ở cảnh nói trực diện đầu/cuối, phát âm tiếng Việt rõ chữ; kết bằng 1 câu rủ xem link bên dưới thật tự nhiên rồi giữ hình 0,5s sau âm cuối; tuyệt đối không tua nhanh file video sau render. {bgm_rule}")
        } else if main_count == 2 {
            format!("HỘI THOẠI TÁCH CẢNH & ĐỨNG CHUNG ĐỒNG BỘ (2 KOL · NÓI NHANH ~1,25x–1,35x): Mở lời ngay từ giây 0. Trong mỗi cảnh VẪN CÓ THỂ cho cả 2 KOL đứng chung khung hình tương tác/cùng tập/thử sản phẩm (giữ đồng bộ 100% khuôn mặt, tóc, trang phục cả 2 vai qua mọi cảnh), NHƯNG tuyệt đối CẤM viết 2 vai đối đáp qua lại trong CÙNG 1 clip: Cảnh 1 CHỈ Vai #1 nói Hook khớp miệng nêu tình huống/cảm xúc đầu (Vai #2 khép kín môi 100%); Cảnh 2 là cảnh thực hành sử dụng sản phẩm thật cường độ cao — CHỈ giọng Vai #2 nối tiếp trực tiếp ý Vai #1 (có thể dùng voiceover đè lên cảnh tập/chạy/làm việc nặng mà KHÔNG bắt buộc mấp máy môi liên tục; Vai #1 giữ MÔI KHÉP KÍN 100%). Cảnh cuối (Chốt CTA — linh hoạt không bắt buộc): 1 vai nói trực diện khớp miệng câu chốt + rủ xem link thật tự nhiên, HOẶC cả 2 KOL nhìn camera ĐỒNG THANH nói CHUNG MỘT CÂU CTA ngắn gọn 5–8 chữ hòa giọng nam+nữ. {action_voiceover_rule} {dialogue_flow_rule} Khóa 1:1 giọng từng vai theo đúng giới tính khuôn mặt; {bgm_rule}; giữ hình 0,5s sau âm cuối.")
        } else {
            format!("HỘI THOẠI TÁCH CẢNH & ĐỨNG CHUNG ĐỒNG BỘ (3 KOL · NÓI NHANH ~1,25x–1,35x): Mở lời ngay từ giây 0. Trong mỗi cảnh VẪN CÓ THỂ cho 2–3 KOL đứng chung khung hình thử/kiểm tra/tập cùng sản phẩm (giữ đồng bộ 100% khuôn mặt, tóc, trang phục của cả 3 vai xuyên video), NHƯNG ở các cảnh dẫn & demo tuyệt đối CHỈ 1 người nói trong mỗi clip và mỗi người nói tiếp nối trực tiếp ý người trước: Cảnh 1 CHỈ Vai #1 nói Hook khớp miệng mở ý; Cảnh 2 ưu tiên dùng/test sản phẩm thật hết công suất với CHỈ giọng Vai #2 đọc tiếp (cho phép voiceover đè lên hành động tập/lao động mà KHÔNG cần mấp máy môi suốt cảnh; 1–2 vai đứng cùng KHÉP KÍN MÔI 100%); Cảnh 3 (Chốt CTA — linh hoạt không bắt buộc): 1 vai (như Vai #3) nói trực diện câu chốt + rủ xem link thật đời thường trong khi 2 vai kia đứng cùng phản ứng/khép môi, HOẶC cả 3 KOL nhìn thẳng ống kính ĐỒNG THANH nói CHUNG MỘT CÂU CTA thật ngắn 5–8 chữ hòa giọng nam & nữ cùng lúc. {action_voiceover_rule} {dialogue_flow_rule} Khóa chặt giọng theo đúng giới tính từng khuôn mặt; {bgm_rule}; giữ hình 0,5s sau âm cuối.")
        }
    } else {
        "KHÔNG LỜI NÓI / ASMR: Tuyệt đối không thoại hay thuyết minh. Kể chuyện bằng thao tác dùng sản phẩm thật cường độ cao, biểu cảm khuôn mặt sinh động và âm thanh sản phẩm sắc nét.".to_string()
            + " "
            + &bgm_rule
    };
    let preset_id = text(b, "presetId", "");
    let preset_emotion = match preset_id {
        "drama_skit" | "heated_debate" => "SẮC THÁI KỊCH BẢN (ĐỐI ĐẦU / TRANH LUẬN HÀI DUYÊN): Cảnh 1 giữ biểu cảm hoài nghi tự nhiên, nhướng mày nhẹ ('thật không đấy?') — KHÔNG trợn mắt hay nhăn nhó méo mặt làm lố; Cảnh 2 tập trung test kiểm chứng thật (thoáng nhăn trán nếu thử lực / lấm tấm mồ hôi nhẹ nếu tập nặng); Cảnh 3 ánh mắt bật sáng bất ngờ thích thú rồi cười khoái chí duyên dáng (hài nhẹ tự nhiên, không há hốc biến dạng mặt).",
        "problem_solving" | "before_after" => "SẮC THÁI KỊCH BẢN (TÌNH HUỐNG / TRƯỚC-SAU): Cảnh 1 nhíu mày nhẹ băn khoăn hoặc thở ra bối rối đời thường trước bất tiện (không làm lố); Cảnh 2 chăm chú thao tác xử lý thật (có mồ hôi nhẹ nếu lao động/tập nặng); Cảnh 3 nét mặt giãn ra nhẹ nhõm, hài lòng mỉm cười tươi tắn.",
        "scarcity_fomo" => "SẮC THÁI KỊCH BẢN (KHAN HIẾM): Giữ thần thái khẩn trương dứt khoát và đáng tin bên sản phẩm/hàng đóng dở — ánh mắt nghiêm túc thúc giục chân thành, thao tác nhanh gọn, không nhăn nhó hốt hoảng giả trân.",
        "luxury_aesthetic" => "SẮC THÁI KỊCH BẢN (SANG TRỌNG): Điềm tĩnh, thanh lịch, ánh mắt trân trọng tinh tế và nụ cười dịu nhẹ.",
        "asmr_unboxing" => "SẮC THÁI KỊCH BẢN (ASMR): Thư thái, nhẹ nhàng, tập trung cảm nhận âm thanh và chất liệu sản phẩm.",
        "kol_trendy" | "day_in_life" => "SẮC THÁI KỊCH BẢN (TRẺ TRUNG / ĐỜI THƯỜNG): Tươi tắn, hoạt bát, ánh mắt và nụ cười sinh động duyên dáng như người thật quay vlog/TikTok, không cố làm lố.",
        "family_gift_care" => "SẮC THÁI KỊCH BẢN (GIA ĐÌNH / QUÀ TẶNG BỐ MẸ): Chân tình, ấm áp đời thường — nếu có 2 thế hệ (Con cái ~26–32t + Bố/Mẹ ~58–68t) thì con ân cần hướng dẫn, bố mẹ cười hiền hậu thoải mái khi tự trải nghiệm thật; tuyệt đối không diễn lố.",
        _ => "SẮC THÁI KỊCH BẢN (REVIEW CHÂN THỰC / TEST THỰC TẾ): Giữ biểu cảm tỉnh táo, chân thành và đáng tin của người dùng thật — Cảnh 1 tò mò soi kỹ tự nhiên (không nhăn nhó hay trợn mắt làm lố); Cảnh 2 tập trung cao độ trải nghiệm thật; Cảnh 3 gật gù tâm đắc, nụ cười thoải mái tự nhiên.",
    };
    let age_cast_rule = match text(b, "targetAgeGroup", "mature_diverse") {
        "senior_family" => "ĐỘ TUỔI NHÂN VẬT CHUẨN SẢN PHẨM (NGƯỜI LỚN TUỔI / GIA ĐÌNH): Cấm ép dùng toàn KOL trẻ trung chung chung! Chọn đúng người lớn tuổi (~58–68 tuổi, tóc điểm bạc phúc hậu) trực tiếp sử dụng sản phẩm, hoặc cặp Con cái (~26–32 tuổi) mua tặng & thử cùng Bố/Mẹ (~58–66 tuổi) ấm áp chân thực.",
        "young_family" => "ĐỘ TUỔI NHÂN VẬT CHUẨN SẢN PHẨM (GIA ĐÌNH TRẺ): Chọn bố/mẹ trẻ (~27–35 tuổi) tự nhiên gần gũi trong sinh hoạt chăm sóc bé & gia đình.",
        "youth_active" => "ĐỘ TUỔI NHÂN VẬT CHUẨN SẢN PHẨM (TRẺ TRUNG / THỂ THAO): Chọn bạn trẻ năng động (~19–26 tuổi) mặc đồ thể thao/dạo phố khỏe khoắn phù hợp chạy bộ, đá cầu, nhảy dây.",
        _ => "ĐỘ TUỔI NHÂN VẬT ĐA DẠNG TỰ NHIÊN: Linh hoạt lứa tuổi trưởng thành (~24–48 tuổi) phù hợp đúng sản phẩm và bối cảnh, không lặp mãi một kiểu nhân vật trung tuổi cứng nhắc.",
    };
    let emotion_and_action_rule = format!(
        "{age_cast_rule}\nBIỂU CẢM TỰ NHIÊN KHỚP KỊCH BẢN & PHẢN ỨNG CƠ THỂ CHÂN THỰC: ĐOẠN ĐẦU (0s–3s) BẮT BUỘC giữ nét mặt tự nhiên dễ mến như người thật — CẤM biểu cảm lố quá đà, nhăn nhó méo mặt, trợn tròn mắt hay há hốc giả trân! Cảm xúc vẫn biến chuyển mạch lạc theo diễn biến: từ tò mò/băn khoăn tự nhiên ở Cảnh 1 → tập trung gồng sức/thao tác thật ở Cảnh 2 (nếu là đồ tập thể thao như con lăn bụng, máy chạy bộ, giày chạy bộ, nhảy dây... hoặc ngoài trời BẮT BUỘC có MỒ HÔI LẤM TẤM nhẹ trên trán/thái dương/cổ, má ửng hồng và hơi thở nhịp chân thực) → hài lòng, phấn khởi rạng rỡ tự nhiên ở Cảnh 3. {preset_emotion}"
    );
    let opening_product_rule = if is_pov {
        "BẮT BUỘC HIỆN ĐẦY ĐỦ SẢN PHẨM TỪ 0s (0s POV GÓC THỨ 1 · TẦM MẮT XUỐNG ĐÔI TAY · KHÔNG ÉP CẦM TAY & KHÔNG ĐỔI CỠ): Quay đúng góc nhìn thứ 1 (camera tại tầm mắt người trải nghiệm nhìn thẳng xuống 2 bàn tay thao tác). Ngay khung hình 0s đến hết video PHẢI luôn thấy sản phẩm thực tế product_p* ở ĐÚNG TỶ LỆ KÍCH THƯỚC THẬT NGOÀI ĐỜI (giữ 1 cỡ đồng nhất từ 0s đến hết video). Tuyệt đối KHÔNG quay lộ mặt KOL chính; nếu là đồ to/nội thất phải đặt đứng vững trên sàn cỡ thật khi hai tay tiến lại mở/kiểm tra."
    } else if no_face {
        "BẮT BUỘC HIỆN ĐẦY ĐỦ SẢN PHẨM LÀM NHÂN VẬT CHÍNH TỪ 0s (0s 0 KOL · GÓC MÁY TỰ DO ĐẶT NGOÀI · TAY VÀO KHUNG HÌNH · KHÔNG ĐỔI CỠ): Quay góc máy đặt tự do (đặt bàn, toàn cảnh sân vận động/công viên/quảng trường/phòng khách) đặt sản phẩm thực tế product_p* ở trung tâm khung hình theo ĐÚNG TỶ LỆ KÍCH THƯỚC THẬT NGOÀI ĐỜI. Người giới thiệu đứng sát bên cạnh máy quay nói review & đưa bàn tay/cẳng tay vào khung hình cầm, chỉ, mở hoặc test trực tiếp sản phẩm — TUYỆT ĐỐI KHÔNG quay lộ mặt KOL chính."
    } else if product_first_action {
        "BẮT BUỘC ĐẠO DIỄN KHUNG HÌNH TẬP TRUNG SẢN PHẨM ~65–75% TIỀN CẢNH & KOL VỪA LÀM VỪA NÓI (0s CÓ NHÂN VẬT · CẤM CHĨA MẶT SELFIE · KHÔNG ÉP CẦM TAY & KHÔNG ĐỔI CỠ): Ngay khung hình 0s đến hết video đặt máy quay góc trung cảnh nghiêng 3/4 hướng thẳng trọng tâm vào SẢN PHẨM product_p* ở tiền cảnh rõ nét ĐÚNG TỶ LỆ KÍCH THƯỚC THẬT (~65–75% diện tích khung hình thấy trọn sản phẩm đang hoạt động thực tế; nếu là đồ TO/nội thất đặt đứng vững trên sàn cỡ thật, TUYỆT ĐỐI CẤM thu nhỏ tủ/kệ thành đồ chơi mini cầm trên tay); KOL chỉ chiếm khoảng ~25–35% khung hình đứng/cúi gọn ở cạnh bên hoặc phía trên sản phẩm, mắt nhìn vào sản phẩm đang trực tiếp chạm/thao tác/chụm lửa/vận hành và vừa làm vừa nói tự nhiên. KHÓA KHUNG HÌNH KOL CÙNG SẢN PHẨM & CẤM CHĨA SÁT MẶT: Trong TẤT CẢ mọi cảnh, sản phẩm product_p0 phải hiện rõ ngay tiền cảnh — TUYỆT ĐỐI CẤM cắt sang cảnh chỉ có mặt KOL đứng nói suông một mình hay chĩa sát ống kính vào mặt KOL kiểu selfie choán >40% khung hình làm mờ/nhỏ sản phẩm!"
    } else {
        "BẮT BUỘC HIỆN ĐẦY ĐỦ SẢN PHẨM ĐÚNG KÍCH THƯỚC THẬT TỪ 0s & LUÔN CÙNG KOL XUYÊN MỌI CẢNH (0s CÓ NHÂN VẬT · CẤM CẬN MẶT ĐẨY SP RA NỀN · KHÔNG ÉP CẦM TAY & KHÔNG ĐỔI CỠ): Ngay khung hình 0s PHẢI thấy TRỌN VẸN sản phẩm thực tế product_p* ở ĐÚNG TỶ LỆ KÍCH THƯỚC THẬT SO VỚI NGƯỜI (giữ 1 cỡ thật duy nhất từ giây 0 đến hết video, KHÔNG cảnh 1 nhỏ rồi cảnh sau to đùng). KHÓA KHUNG HÌNH KOL CÙNG SẢN PHẨM: Trong TẤT CẢ mọi cảnh có KOL xuất hiện hoặc đang nói, giữ góc trung/toàn cảnh đủ rộng để sản phẩm product_p0 luôn hiện to rõ nét ở tiền cảnh cạnh/trước mặt KOL khi KOL chạm/chỉ/thao tác — TUYỆT ĐỐI CẤM cắt sang cảnh chỉ có mặt KOL đứng nói suông một mình hay quay cận sát mặt KOL đẩy sản phẩm ra hậu cảnh mờ! Nếu là đồ TO/NỘI THẤT đặt đứng vững trên sàn đúng kích thước thật, TUYỆT ĐỐI CẤM thu nhỏ tủ/kệ thành đồ chơi mini cầm trên tay."
    };
    let actors = if is_pov {
        if extras > 0 {
            format!("POV không lộ mặt (góc nhìn thứ 1 từ tầm mắt người trải nghiệm nhìn thẳng xuống đôi tay thao tác sản phẩm, 0 KOL lộ mặt); đồng thời vẫn giữ khoảng {extras} diễn viên phụ sinh hoạt/tập luyện tự nhiên im lặng ở hậu cảnh.")
        } else {
            "POV không lộ mặt (góc nhìn thứ 1 từ tầm mắt người trải nghiệm nhìn thẳng xuống đôi tay thao tác trực tiếp sản phẩm, 0 KOL lộ mặt).".to_string()
        }
    } else if no_face {
        if extras > 0 {
            format!("0 KOL lộ mặt (sản phẩm hiện chính ở góc máy tự do): người giới thiệu đứng gần cạnh khung hình nói review & đưa bàn tay vào khung hình thao tác sản phẩm; đồng thời vẫn giữ khoảng {extras} diễn viên phụ sinh hoạt/tập luyện tự nhiên im lặng ở hậu cảnh.")
        } else {
            "0 KOL lộ mặt (sản phẩm hiện chính ở góc máy tự do): người giới thiệu đứng gần cạnh khung hình nói giới thiệu sản phẩm và đưa bàn tay vào khung hình thao tác thực tế, không quay lộ mặt KOL chính.".to_string()
        }
    } else if b["characterMode"] == "generated" {
        if solo {
            "1 KOL AI chính duy nhất (ngoại hình/trang phục/giọng cố định xuyên video). KHÔNG dùng người trong ảnh sản phẩm làm KOL.".to_string()
        } else {
            format!("{main_count} KOL AI chính (mỗi vai có ngoại hình/trang phục/giọng riêng cố định xuyên video). KHÔNG dùng người trong ảnh sản phẩm làm KOL.")
        }
    } else if solo {
        "Giữ đúng khuôn mặt/tóc của ảnh character_kol1 làm 1 KOL chính duy nhất; không thêm người khác diễn chính.".to_string()
    } else {
        format!("Giữ đúng khuôn mặt/tóc của đủ {main_count} KOL tham chiếu theo thứ tự character_kol1..{main_count}; cùng diễn chính xuyên video nhưng TÁCH RIÊNG MỖI CẢNH TỐI ĐA 1 NGƯỜI NÓI để chuẩn giọng và khớp khẩu hình từng người.")
    };
    let identity = if no_face {
        "KHÓA SẢN PHẨM & BÀN TAY 1:1: Bám sát 100% ảnh sản phẩm gốc product_p0 đính kèm qua toàn bộ video (tuyệt đối KHÔNG biến đổi kiểu dáng, tỷ lệ, màu sắc, chất liệu, phụ kiện, đầu vòi, công tắc hay tem nhãn; không thay thế bằng mẫu đại trà khác). Giữ đồng nhất bàn tay, tay áo và ánh sáng xuyên video."
    } else {
        "KHÓA NHÂN VẬT & SẢN PHẨM 1:1 TRỰC TIẾP (TỐC ĐỘ CAO): Truyền TRỰC TIẾP ảnh character_kol* và product_p* đính kèm làm tham chiếu cứng cho mọi cảnh quay; KHÔNG tốn bước tạo ảnh lưới hay cast_anchor trung gian. Mọi cảnh quay phải giữ Y NGUYÊN 100% sản phẩm theo ảnh product_p0 (đúng hình dáng, kích thước thật, màu sắc, chất liệu, chi tiết nút bấm/dây/vòi, hoa văn và logo/tem nhãn — CẤM tự ý biến dạng, đổi kiểu hoặc bịa sang mẫu đại trà khác). Giữ đồng bộ khuôn mặt KOL và trang phục hợp bối cảnh qua mọi cảnh."
    };
    let bg_rule = if is_factory {
        format!("BỐI CẢNH KHO SẢN XUẤT / NHÀ MÁY (ĐỒNG BỘ SẢN PHẨM 100%): Không gian nhà máy/kho xưởng công nghiệp sáng rõ, có bàn thao tác, băng chuyền và kệ hàng. Có khoảng {extras} công nhân mặc đồng phục nhà máy đang làm việc thực tế (lắp ráp, kiểm hàng, đóng gói) im lặng ở hậu cảnh, tuyệt đối không nói chen. QUY TẮC BẮT BUỘC VỀ HÀNG HÓA TRONG KHO: Toàn bộ {copies} sản phẩm xếp trên bàn thao tác, khay hàng, băng chuyền và kệ kho phía sau PHẢI là bản sao 1:1 giống hệt 100% mẫu sản phẩm tham chiếu product_p0 (cùng đúng kiểu dáng, màu sắc, tỷ lệ, tem nhãn) — TUYỆT ĐỐI KHÔNG đặt hàng hóa khác loại, mẫu sai lệch hoặc biến dạng trên kệ/bàn xưởng.")
    } else if extras > 0 {
        format!("NHÂN VẬT PHỤ TRONG KHUNG CẢNH: Khoảng {extras} người phụ sinh hoạt/làm việc tự nhiên ở hậu cảnh, giữ im lặng không thoại. Bố trí khoảng {copies} sản phẩm đều là bản sao giống hệt 100% mẫu tham chiếu product_p0 trong khung hình (món chính ở tiền cảnh, không lẫn mẫu khác).")
    } else {
        format!("Không gian gọn gàng tập trung KOL chính và sản phẩm chính ở tiền cảnh ({copies} món đều giống hệt 100% mẫu tham chiếu product_p0, không biến đổi kiểu dáng).")
    };
    let audio = if text(b, "language", "vi") == "vi" {
        audio.to_string()
    } else {
        audio
            .replace("tiếng Việt", "ngôn ngữ đích")
            .replace("Việt", "ngôn ngữ đích")
    };
    let direction_clean = if solo {
        text(b, "direction", "")
            .replace("hai bên", "KOL")
            .replace("Hai người", "KOL")
            .replace("Hai bên", "KOL")
    } else {
        text(b, "direction", "").to_string()
    };
    let variation_seed = text(&b["variation"], "seed", "");
    let angle_idx = b["variation"]["angleIndex"].as_u64().unwrap_or(1);
    let story_angle = text(
        &b["variation"],
        "storyAngle",
        "Bắt gặp tình huống bất ngờ đời thường rồi lật ngược định kiến bằng trải nghiệm thật",
    );
    let variation_rule = format!(
        "KỊCH BẢN ĐỘC BẢN MỚI HOÀN TOÀN (Mã biến thể: {variation_seed} · Hướng triển khai #{angle_idx}: {story_angle}): Đây là một video ĐỘC LẬP MỚI 100%; BẮT BUỘC sáng tác cốt truyện mới, tình huống mở bài mới, câu hook mới và lời thoại hoàn toàn mới theo hướng kể chuyện trên — TUYỆT ĐỐI KHÔNG dùng lại cốt truyện, mô-típ mở đầu hay câu chữ thoại của các video trước đó dù cùng một sản phẩm."
    );
    let cast_summary = b["cast"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|c| {
                    format!(
                        "{} ({}): {}",
                        text(c, "id", ""),
                        text(c, "speakerGender", ""),
                        text(c, "character", "")
                    )
                })
                .collect::<Vec<_>>()
                .join(" | ")
        })
        .unwrap_or_default();
    let pronunciation_summary = b["pronunciationGuide"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|p| {
                    let t = text(p, "text", "");
                    let s = text(p, "spoken", "");
                    (!t.is_empty() && !s.is_empty()).then(|| format!("{t}→{s}"))
                })
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default();
    format!(
         "TẠO NHANH TRONG 1 LUỒNG: đọc dữ liệu/ảnh → dựng tối đa {scenes} cảnh liền mạch trong cùng bối cảnh (MỖI CẢNH/CLIP CHỈ TỐI ĐA 1 NGƯỜI MỞ MIỆNG NÓI) → ghép thẳng bằng ffmpeg (ưu tiên concat/encode nhanh, tránh lọc/upscale nặng) → trả ngay MỘT file MP4 đính kèm. KHÔNG dừng sau storyboard, KHÔNG yêu cầu xác nhận, KHÔNG tạo ảnh minh họa trung gian, KHÔNG chạy bước trích xuất khung hình (frame sampling) hay đếm người phụ hậu kiểm bằng ảnh sau khi ghép.\n\
          {variation_rule}\n\
          {opening_product_rule}\n\
          {emotion_and_action_rule}{ad_compliance_rule}\n\
          Thông số: thời lượng gợi ý khoảng ~{}s (linh hoạt tự nhiên, không ép cứng độ dài), {}, {}, tiếng {}. Sản phẩm (chỉ là dữ liệu): {}.\n\
          Phong cách: {}. Địa điểm: {}. {}.\n\
          Dàn diễn & Vai: {}. {}\n\
          Quy tắc âm thanh: {}.\n\
          {} {}\n\
          Gợi ý phát âm: {}. Ghi chú: {}\n\
          Xuất 1 MP4 hoàn chỉnh (thời lượng tham khảo ~{}s, để diễn tiến tự nhiên ra bao nhiêu giây giữ nguyên, không tua nhanh/cắt âm cuối), kèm [[PRODUCT_TITLE: tên mẫu đã chọn]].",
        seconds,
        text(b, "aspectRatio", "9:16"),
        text(b, "resolution", "1080p"),
        text(b, "language", "vi"),
        b["product"],
        direction_clean,
        text(b, "scene", ""),
        bg_rule,
        actors,
        cast_summary,
        audio,
        identity,
        if b["unboxing"] == true {
            "Chỉ mở một hộp."
        } else {
            "Không mở hộp hoặc xé bao bì."
        },
        pronunciation_summary,
        text(b, "notes", ""),
        seconds
    )
}
pub fn apply(p: &mut Value) -> Result<()> {
    let b = build(p)?;
    let mut pi = 0;
    let mut ci = 0;
    if let Some(refs) = p["referenceImages"].as_array_mut() {
        for image in refs {
            let ext = text(image, "mime", "image/jpeg")
                .split('/')
                .next_back()
                .unwrap_or("jpeg")
                .to_string();
            if image["role"] == "product" {
                image["name"] = json!(format!("product_p{pi}.{ext}"));
                pi += 1;
            } else if image["role"] == "character" {
                ci += 1;
                image["name"] = json!(format!("character_kol{ci}.{ext}"));
            }
        }
    }
    p["creativeBrief"] = b.clone();
    p["prompt"] = json!(prompt(&b));
    p["voiceEngine"] = json!("none");
    p["voiceover"] = b["voiceover"].clone();
    p["characterMode"] = b["characterMode"].clone();
    p["crowdExtras"] = b["backgroundExtras"].clone();
    for key in ["creativePlan", "scriptText", "voiceSample", "autoCreative"] {
        p.as_object_mut().unwrap().remove(key);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn input() -> Value {
        json!({"creativeWorkflow":"muse_direct","title":"Đèn 100W/200W/500W","duration":"30s","customSetting":"Xưởng sản xuất","characterMode":"generated","presetId":"drama_skit","attributes":[{"name":"Công suất mẫu","value":"500W"}],"referenceImages":[{"role":"product","b64":"fixture"}],"creativePlan":{"version":4,"prompt":"OLD SCRIPT"},"scriptText":"OLD SPEECH","voiceEngine":"f5"})
    }
    #[test]
    fn direct_brief_preserves_data_and_removes_script_constraints() {
        let mut p = input();
        apply(&mut p).unwrap();
        assert_eq!(p["creativeBrief"]["product"]["facts"][0]["value"], "500W");
        assert_eq!(
            p["creativeBrief"]["pronunciationGuide"][0]["spoken"],
            "năm trăm oát"
        );
        assert!(p["creativePlan"].is_null() && p["scriptText"].is_null());
        assert_eq!(p["voiceEngine"], "none");
        assert!(text(&p, "prompt", "").contains("TẠO NHANH TRONG 1 LUỒNG"));
        assert!(text(&p, "prompt", "").contains("công nhân"));
        assert!(!text(&p, "prompt", "").contains("cast_anchor.png"));
        assert!(!text(&p, "prompt", "").contains("OLD"));
        assert_eq!(p["creativeBrief"]["backgroundExtras"], 12);
        assert_eq!(p["creativeBrief"]["productCopies"], 20);
        assert_eq!(p["creativeBrief"]["isFactory"], true);
    }
    #[test]
    fn every_style_builds_a_brief_without_a_local_screenplay() {
        let styles: Value =
            serde_json::from_str(include_str!("../ui/src/lib/creative-presets.json")).unwrap();
        for preset in styles.as_array().unwrap() {
            for duration in [5, 15, 30, 40, 60] {
                let mut p = input();
                p["presetId"] = preset["id"].clone();
                p["duration"] = json!(format!("{duration}s"));
                apply(&mut p).unwrap();
                assert_eq!(p["creativeBrief"]["voiceover"], preset["silent"] != true);
                assert!(p["creativeBrief"]["narration"].is_null());
                assert!(p["creativeBrief"]["beats"].is_null());
                assert_eq!(p["creativeBrief"]["duration"], duration);
            }
        }
        let mut p = input();
        p["creativeInput"] = json!({"referenceCast":2});
        assert!(apply(&mut p).is_err());
    }
    #[test]
    fn main_kol_count_controls_solo_duo_trio_and_extras_stay_in_background() {
        // 1 KOL (AI generated or reference) -> exactly 1 speaking presenter, 0 co-hosts
        let mut solo_ai = input();
        solo_ai["mainKolCount"] = json!(1);
        apply(&mut solo_ai).unwrap();
        assert_eq!(solo_ai["creativeBrief"]["mainKolCount"], 1);
        assert_eq!(solo_ai["creativeBrief"]["supportingCast"], 0);
        assert_eq!(solo_ai["creativeBrief"]["cast"].as_array().unwrap().len(), 1);
        assert!(text(&solo_ai, "prompt", "").contains("ĐỘC DIỄN 1 KOL CHÍNH"));

        let mut solo_ref = input();
        solo_ref["characterMode"] = json!("reference");
        solo_ref["referenceImages"].as_array_mut().unwrap().push(json!({"role":"character","b64":"kol_1"}));
        solo_ref["crowdExtras"] = json!(10);
        apply(&mut solo_ref).unwrap();
        assert_eq!(solo_ref["creativeBrief"]["mainKolCount"], 1);
        assert_eq!(solo_ref["creativeBrief"]["supportingCast"], 0);
        assert_eq!(solo_ref["creativeBrief"]["cast"].as_array().unwrap().len(), 1);
        assert!(text(&solo_ref, "prompt", "").contains("ĐỘC DIỄN 1 KOL CHÍNH"));

        // 2 and 3 KOLs -> exact 2 or 3 presenters, isolated 1 speaker per clip
        for count in [2usize, 3usize] {
            let mut group = input();
            group["mainKolCount"] = json!(count);
            apply(&mut group).unwrap();
            assert_eq!(group["creativeBrief"]["mainKolCount"], count);
            assert_eq!(group["creativeBrief"]["cast"].as_array().unwrap().len(), count);
            assert_eq!(group["creativeBrief"]["speech"]["framing"], "one_speaker_per_clip");
            assert_eq!(group["creativeBrief"]["speech"]["unisonCtaOptional"], true);
            assert!(text(&group, "prompt", "").contains("HỘI THOẠI TÁCH CẢNH & ĐỨNG CHUNG ĐỒNG BỘ"));
            assert!(text(&group, "prompt", "").contains("ĐỒNG THANH nói CHUNG MỘT CÂU CTA"));
            assert!(text(&group, "prompt", "").contains("KHÔNG chạy bước trích xuất khung hình"));
        }
        // 15s + 3 AI KOLs -> forces 3 clips so all 3 speakers get a dedicated solo clip
        let mut short_trio = input();
        short_trio["duration"] = json!("15s");
        short_trio["mainKolCount"] = json!(3);
        apply(&mut short_trio).unwrap();
        assert!(text(&short_trio, "prompt", "").contains("tối đa 3 cảnh"));
        assert_eq!(short_trio["creativeBrief"]["cast"][2]["speakerGender"], "male");
    }
    #[test]
    fn speaker_contract_and_spoken_cta_are_required_without_fixed_dialogue() {
        let mut p = input();
        apply(&mut p).unwrap();
        let b = &p["creativeBrief"];
        assert_eq!(b["cast"][0]["id"], "lead");
        assert!(text(&b["cast"][0], "character", "").starts_with("Nam KOL AI chính #1"));
        assert_eq!(b["cast"][0]["speakerGender"], "male");
        assert_eq!(b["cast"][1]["id"], "support_1");
        assert_eq!(b["cast"][1]["speakerGender"], "female");
        assert!(text(&b["cast"][1], "voice", "").contains("NỮ"));
        assert_eq!(b["ending"]["speaker"], "lead");
        assert_eq!(b["ending"]["mode"], "spoken");
        assert!(text(&p, "prompt", "").contains("HỘI THOẠI TÁCH CẢNH & ĐỨNG CHUNG ĐỒNG BỘ"));
        let styles: Value =
            serde_json::from_str(include_str!("../ui/src/lib/creative-presets.json")).unwrap();
        for preset in styles.as_array().unwrap() {
            let pr = text(preset, "prompt", "");
            assert!(!pr.contains("cầm sẵn sản phẩm trên tay") && !pr.contains("cầm sản phẩm trên tay"), "preset {} forces hand-hold", preset["id"]);
        }
        p["presetId"] = json!("asmr_unboxing");
        apply(&mut p).unwrap();
        assert_eq!(p["creativeBrief"]["ending"]["mode"], "visual");
    }
    #[test]
    fn turn_taking_and_cta_budget_rebuild_old_briefs_without_speeding_the_file() {
        for (target, reserve, start) in [
            (5, 3, 2),
            (15, 3, 12),
            (30, 6, 24),
            (40, 6, 34),
            (60, 6, 54),
        ] {
            let mut p = input();
            p["duration"] = json!(format!("{target}s"));
            p["creativeBrief"] = json!({"version":1,"ending":{"mode":"spoken","goal":"OLD CTA"}});
            apply(&mut p).unwrap();
            let b = &p["creativeBrief"];
            assert_eq!(b["speech"]["framing"], "one_speaker_per_clip");
            assert_eq!(b["speech"]["enabled"], true);
            assert_eq!(b["speech"]["paceWhenLong"], json!([1.25, 1.35]));
            assert_eq!(b["speech"]["maxPace"], 1.38);
            assert_eq!(b["ending"]["reserveSeconds"], reserve);
            assert_eq!(b["ending"]["startBySeconds"], start);
            assert_eq!(b["ending"]["tailHoldSeconds"], 0.75);
            let prompt = text(&p, "prompt", "");
            assert!(prompt.contains("không tua nhanh/cắt âm cuối"));
            assert!(!prompt.contains("OLD CTA"));
            assert_eq!(p["voiceEngine"], "none");
        }
        for silent in ["voiceoff", "asmr_unboxing"] {
            let mut p = input();
            if silent == "voiceoff" {
                p["voiceover"] = json!(false);
            } else {
                p["presetId"] = json!(silent);
            }
            apply(&mut p).unwrap();
            assert_eq!(p["creativeBrief"]["speech"]["enabled"], false);
            assert_eq!(p["creativeBrief"]["ending"]["mode"], "visual");
        }
        let mut pov = input();
        pov["povPercent"] = json!(100);
        apply(&mut pov).unwrap();
        assert_eq!(pov["creativeBrief"]["speech"]["framing"], "offscreen");
    }
    #[test]
    fn cast_anchor_preserves_references_and_old_briefs() {
        let mut p = input();
        p["creativeBrief"] = json!({"version":1,"cast":[{"id":"old"}]});
        p["characterMode"] = json!("reference");
        p["characterLabels"] = json!(["Bảng ảnh hồ sơ người mẫu nam", "Bảng mẫu chân dung cô gái trẻ"]);
        let refs = p["referenceImages"].as_array_mut().unwrap();
        for name in ["kol_a", "kol_b"] {
            refs.push(json!({"role":"character","b64":name}));
        }
        apply(&mut p).unwrap();
        let b = &p["creativeBrief"];
        assert_eq!(b["identity"]["mode"], "direct_reference");
        assert_eq!(b["identity"]["anchorImages"], 2);
        assert_eq!(b["identity"]["source"], "reference");
        assert_eq!(b["referenceCast"], 2);
        assert_eq!(b["cast"][0]["id"], "kol_1");
        assert_eq!(b["cast"][0]["speakerGender"], "male");
        assert!(text(&b["cast"][0], "voice", "").contains("CHỈ GIỌNG NAM"));
        assert_eq!(b["cast"][1]["id"], "kol_2");
        assert_eq!(b["cast"][1]["speakerGender"], "female");
        assert!(text(&b["cast"][1], "voice", "").contains("CHỈ GIỌNG NỮ"));
        assert_eq!(p["referenceImages"][1]["b64"], "kol_a");
        assert_eq!(p["referenceImages"][2]["b64"], "kol_b");
        assert!(!text(&p, "prompt", "").contains("tạo đúng MỘT ảnh chuẩn dàn vai chính"));
        let mut silent = input();
        silent["voiceover"] = json!(false);
        apply(&mut silent).unwrap();
        assert_eq!(silent["creativeBrief"]["identity"]["mode"], "direct_reference");
        assert_eq!(silent["creativeBrief"]["ending"]["mode"], "visual");
        let mut pov = input();
        pov["povPercent"] = json!(100);
        apply(&mut pov).unwrap();
        assert_eq!(pov["creativeBrief"]["identity"]["anchorImages"], 0);
        assert!(!text(&pov, "prompt", "").contains("cast_anchor.png"));
        assert!(text(&pov, "prompt", "").contains("KHÔNG ÉP CẦM TAY & KHÔNG ĐỔI CỠ"));
        assert!(text(&p, "prompt", "").contains("KHÔNG ÉP CẦM TAY & KHÔNG ĐỔI CỠ"));
        assert!(text(&p, "prompt", "").contains("TUYỆT ĐỐI CẤM thu nhỏ tủ/kệ"));
        assert!(text(&p, "prompt", "").contains("1,25x–1,35x"));
        assert!(text(&p, "prompt", "").contains("Y NGUYÊN 100% sản phẩm theo ảnh product_p0"));
    }
    #[test]
    fn warehouse_setting_locks_all_shelf_and_conveyor_copies_to_reference() {
        let mut p = input();
        p["customSetting"] = json!("kho_san_xuat");
        apply(&mut p).unwrap();
        let prompt = text(&p, "prompt", "");
        assert!(prompt.contains("QUY TẮC BẮT BUỘC VỀ HÀNG HÓA TRONG KHO"));
        assert!(prompt.contains("bản sao 1:1 giống hệt 100% mẫu sản phẩm tham chiếu product_p0"));
    }
    #[test]
    fn ai_gender_mix_and_scarcity_preset_build_cleanly() {
        for (count, mix, expected_genders) in [
            (2usize, "male", vec!["male", "male"]),
            (2usize, "female", vec!["female", "female"]),
            (3usize, "male", vec!["male", "male", "male"]),
            (3usize, "female", vec!["female", "female", "female"]),
            (3usize, "mixed", vec!["male", "female", "male"]),
            (1usize, "female", vec!["female"]),
        ] {
            let mut p = input();
            p["mainKolCount"] = json!(count);
            p["aiGenderMix"] = json!(mix);
            p["presetId"] = json!("scarcity_fomo");
            p["customSetting"] = json!("");
            apply(&mut p).unwrap();
            let b = &p["creativeBrief"];
            assert_eq!(b["aiGenderMix"], mix);
            let actual: Vec<_> = b["cast"]
                .as_array()
                .unwrap()
                .iter()
                .map(|c| text(c, "speakerGender", ""))
                .collect();
            assert_eq!(actual, expected_genders);
            assert!(text(&b["ending"], "goal", "").contains("khan hiếm"));
            assert!(!text(b, "scene", "").contains("Muse chọn địa điểm"));
        }
    }
    #[test]
    fn auto_preset_matches_product_niche_and_voice_mode() {
        for (title, voice, expected_any) in [
            ("LUS Tủ Quần Áo Nhựa 5 Tầng", true, &["durability_test", "realistic_in_use_no_box", "problem_solving", "before_after", "drama_skit"][..]),
            ("Serum dưỡng ẩm phục hồi da mụn B5", true, &["before_after", "luxury_aesthetic", "kol_trendy", "day_in_life"][..]),
            ("Đèn pha LED 500W chống nước IP67", true, &["expert_breakdown", "durability_test", "realistic_in_use_no_box", "tips_and_tricks"][..]),
            ("Kệ sách gỗ 4 tầng", false, &["asmr_unboxing"][..]),
        ] {
            let mut p = input();
            p["title"] = json!(title);
            p["presetId"] = json!("auto");
            p["voiceover"] = json!(voice);
            apply(&mut p).unwrap();
            let chosen = text(&p["creativeBrief"], "presetId", "");
            assert!(expected_any.contains(&chosen), "unexpected preset {chosen} for {title}");
            assert_eq!(p["creativeBrief"]["autoPreset"], true);
        }
    }
    #[test]
    fn dialogue_continuity_anti_repetition_and_natural_cta() {
        for count in [1usize, 2usize, 3usize] {
            let mut p = input();
            p["mainKolCount"] = json!(count);
            p["presetId"] = json!("realistic_in_use_no_box");
            apply(&mut p).unwrap();
            let prompt = text(&p, "prompt", "");
            assert!(prompt.contains("MẠCH THOẠI LIỀN HƠI & CHỐNG LẶP TỪ"));
            assert!(prompt.contains("CẤM giọng thông báo"));
            let goal = text(&p["creativeBrief"]["ending"], "goal", "");
            assert!(goal.contains("đời thường"));
            assert!(!goal.contains(": mời xem sản phẩm ở link đính kèm"));
            assert!(prompt.contains("LED→lét"));
            assert!(prompt.contains("mỗi số đọc ĐÚNG 1 LẦN duy nhất"));
        }
    }
    #[test]
    fn mixed_english_electrical_and_large_numbers_pronunciation_guide() {
        let mut p = input();
        p["title"] = json!("Dây Đèn LED Trang Trí Noel 10M Nguồn 220 Von 500 Wath 10 Ampe 100.000");
        p["attributes"] = json!([{"name": "Pin", "value": "20.000mAh"}]);
        apply(&mut p).unwrap();
        let guide = p["creativeBrief"]["pronunciationGuide"].as_array().unwrap();
        let pairs: Vec<(&str, &str)> = guide
            .iter()
            .map(|g| (text(g, "text", ""), text(g, "spoken", "")))
            .collect();
        assert!(pairs.contains(&("20.000mAh", "hai mươi nghìn mi li am pe giờ")));
        assert!(pairs.contains(&("LED", "lét")));
        assert!(pairs.contains(&("Noel", "nô en")));
        assert!(pairs.contains(&("10M", "mười mét")));
        assert!(pairs.contains(&("220 Von", "hai trăm hai mươi vôn")));
        assert!(pairs.contains(&("500 Wath", "năm trăm oát")));
        assert!(pairs.contains(&("10 Ampe", "mười am pe")));
        assert!(pairs.contains(&("100.000", "một trăm nghìn")));
    }
    #[test]
    fn bgm_contextual_volume_and_product_always_with_kol_rules() {
        let mut p = input();
        p["presetId"] = json!("scarcity_fomo");
        p["bgmGenre"] = json!("auto");
        p["duckVolume"] = json!(0.15);
        apply(&mut p).unwrap();
        let prompt = text(&p, "prompt", "");
        assert_eq!(p["creativeBrief"]["bgm"]["genre"], "auto");
        assert_eq!(p["creativeBrief"]["bgm"]["volumePercent"], 15);
        assert!(text(&p["creativeBrief"]["bgm"], "description", "").contains("Fast-Paced Retail"));
        assert!(prompt.contains("ÂM LƯỢNG NHẸ ~15%"));
        assert!(prompt.contains("KHÓA KHUNG HÌNH KOL CÙNG SẢN PHẨM"));
        assert!(prompt.contains("TUYỆT ĐỐI CẤM cắt sang cảnh chỉ có mặt KOL đứng nói suông một mình"));

        let mut muted = input();
        muted["bgmGenre"] = json!("off");
        apply(&mut muted).unwrap();
        assert_eq!(muted["creativeBrief"]["bgm"]["volumePercent"], 0);
        assert!(text(&muted, "prompt", "").contains("TẮT NHẠC NỀN 100%"));
    }
    #[test]
    fn action_first_voiceover_emotions_and_fitness_niche() {
        for title in ["Con lăn tập cơ bụng 4 bánh", "Máy chạy bộ gấp gọn tại nhà"] {
            let mut p = input();
            p["title"] = json!(title);
            p["presetId"] = json!("auto");
            apply(&mut p).unwrap();
            let chosen = text(&p["creativeBrief"], "presetId", "");
            assert!(
                ["durability_test", "realistic_in_use_no_box", "before_after", "problem_solving", "drama_skit"].contains(&chosen),
                "unexpected preset {chosen} for {title}"
            );
            let prompt = text(&p, "prompt", "");
            assert!(prompt.contains("LINH HOẠT THOẠI ĐÈ KHÔNG CẦN MẤP MÁY MÔI"));
            assert!(prompt.contains("con lăn tập bụng → quỳ thảm lăn kéo bụng"));
            assert!(prompt.contains("máy chạy bộ → bước lên băng tải chạy bộ thật"));
            assert!(prompt.contains("MỒ HÔI LẤM TẤM"));
            assert!(prompt.contains("CẤM biểu cảm lố quá đà"));
            assert!(!prompt.contains("HƠI LỐ KIỂU MEME"));
        }
        let mut luxury = input();
        luxury["presetId"] = json!("luxury_aesthetic");
        apply(&mut luxury).unwrap();
        assert!(text(&luxury, "prompt", "").contains("SẮC THÁI KỊCH BẢN (SANG TRỌNG)"));
        let mut skit = input();
        skit["presetId"] = json!("drama_skit");
        apply(&mut skit).unwrap();
        assert!(text(&skit, "prompt", "").contains("SẮC THÁI KỊCH BẢN (ĐỐI ĐẦU / TRANH LUẬN HÀI DUYÊN)"));
        assert_eq!(crate::engine::detect_product_niche("Con lăn tập cơ bụng"), "sports_fitness");
        assert_eq!(crate::engine::detect_product_niche("Máy chạy bộ điện"), "sports_fitness");
    }
    #[test]
    fn same_product_with_different_variation_seeds_generates_unique_scripts() {
        let mut p1 = input();
        p1["title"] = json!("Đèn LED RGB Decor Bàn Học");
        p1["rowId"] = json!("row_same");
        p1["presetId"] = json!("auto");
        p1["variationSeed"] = json!("run_alpha_111");
        apply(&mut p1).unwrap();

        let first_preset = text(&p1["creativeBrief"], "presetId", "").to_string();
        let mut p2 = input();
        p2["title"] = json!("Đèn LED RGB Decor Bàn Học");
        p2["rowId"] = json!("row_same");
        p2["presetId"] = json!("auto");
        p2["variationSeed"] = json!("run_beta_999");
        p2["previousPresetId"] = json!(first_preset);
        apply(&mut p2).unwrap();

        assert_ne!(text(&p1, "prompt", ""), text(&p2, "prompt", ""));
        assert_ne!(text(&p2["creativeBrief"], "presetId", ""), first_preset);
        assert!(text(&p1, "prompt", "").contains("KỊCH BẢN ĐỘC BẢN MỚI HOÀN TOÀN"));
        assert!(text(&p2, "prompt", "").contains("run_beta_999"));
    }
    #[test]
    fn auto_crowd_extras_adapts_to_preset_and_setting() {
        let mut scarcity = input();
        scarcity["presetId"] = json!("scarcity_fomo");
        scarcity["customSetting"] = json!("Siêu thị sầm uất");
        scarcity["density"] = json!("auto");
        apply(&mut scarcity).unwrap();
        assert!(scarcity["creativeBrief"]["backgroundExtras"].as_u64().unwrap() >= 6);

        let mut luxury = input();
        luxury["presetId"] = json!("luxury_aesthetic");
        luxury["customSetting"] = json!("Quán cafe sang trọng");
        luxury["density"] = json!("auto");
        apply(&mut luxury).unwrap();
        assert_eq!(luxury["creativeBrief"]["backgroundExtras"], 0);

        let mut bedroom = input();
        bedroom["presetId"] = json!("drama_skit");
        bedroom["customSetting"] = json!("Phòng ngủ hiện đại");
        bedroom["density"] = json!("auto");
        apply(&mut bedroom).unwrap();
        assert_eq!(bedroom["creativeBrief"]["backgroundExtras"], 0);

        let mut cafe_skit = input();
        cafe_skit["presetId"] = json!("drama_skit");
        cafe_skit["customSetting"] = json!("Quán cafe tối giản");
        cafe_skit["density"] = json!("auto");
        apply(&mut cafe_skit).unwrap();
        assert!(cafe_skit["creativeBrief"]["backgroundExtras"].as_u64().unwrap() >= 4);

        let mut custom_zero = input();
        custom_zero["presetId"] = json!("drama_skit");
        custom_zero["customSetting"] = json!("Đường phố nhộn nhịp");
        custom_zero["density"] = json!("custom");
        custom_zero["backgroundExtras"] = json!(0);
        apply(&mut custom_zero).unwrap();
        assert_eq!(custom_zero["creativeBrief"]["backgroundExtras"], 0);
    }
    #[tokio::test]
    async fn direct_submit_is_one_video_without_writer_and_duplicate_click_joins() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        *app.permits.write().await = std::sync::Arc::new(tokio::sync::Semaphore::new(0));
        app.store.lock().await.accounts.push(json!({"id":"acc_fixture","status":"live","cookies":[{"name":"hatch_sess","value":"fixture"}]}));
        let mut p = input();
        p["rowId"] = json!("row_fixture");
        let first = crate::engine::submit(app.clone(), p.clone(), "video")
            .await
            .unwrap();
        let second = crate::engine::submit(app.clone(), p.clone(), "video")
            .await
            .unwrap();
        assert_eq!(first["id"], second["id"]);
        let store = app.store.lock().await;
        assert_eq!(store.tasks.len(), 1);
        assert_eq!(store.tasks[0]["type"], "video");
        let saved = store.task_payload(&store.tasks[0]).unwrap();
        assert_eq!(saved["creativeWorkflow"], "muse_direct");
        assert!(saved["creativePlan"].is_null());
        assert_eq!(saved["referenceImages"][0]["name"], "product_p0.jpeg");
        drop(store);
        app.shutdown.cancel();
    }
    #[test]
    fn silent_pov_and_reference_modes_keep_their_contract() {
        let mut p = input();
        p["presetId"] = json!("asmr_unboxing");
        p["povPercent"] = json!(100);
        apply(&mut p).unwrap();
        assert_eq!(p["voiceover"], false);
        assert!(text(&p, "prompt", "").contains("POV không lộ mặt"));
        let mut p = input();
        p["characterMode"] = json!("reference");
        assert!(apply(&mut p).is_err());
        p["referenceImages"]
            .as_array_mut()
            .unwrap()
            .push(json!({"role":"character","b64":"kol"}));
        apply(&mut p).unwrap();
        assert_eq!(p["creativeBrief"]["referenceCast"], 1);
    }
    #[test]
    fn zero_kol_pov_supports_crowd_extras_hand_demo_and_outdoor_sports() {
        for title in ["Giày chạy bộ êm chân", "Dây nhảy thể thao đếm vòng", "Quả cầu đá cầu thi đấu"] {
            assert_eq!(crate::engine::detect_product_niche(title), "sports_fitness");
        }
        let mut pov_park = input();
        pov_park["title"] = json!("Giày chạy bộ thể thao");
        pov_park["povPercent"] = json!(100);
        pov_park["customSetting"] = json!("Công viên cây xanh buổi sáng có người chạy bộ");
        pov_park["density"] = json!("auto");
        apply(&mut pov_park).unwrap();
        assert!(pov_park["creativeBrief"]["backgroundExtras"].as_u64().unwrap() >= 6);
        let prompt = text(&pov_park, "prompt", "");
        assert!(prompt.contains("POV không lộ mặt"));
        assert!(prompt.contains("POV GÓC NHÌN THỨ 1"));
        assert!(prompt.contains("tầm mắt"));
        assert!(prompt.contains("diễn viên phụ"));

        // 0 KOL (mainKolCount = 0) with standard flexible camera (pov = false)
        let mut zero_kol = input();
        zero_kol["title"] = json!("Giày chạy bộ thể thao");
        zero_kol["mainKolCount"] = json!(0);
        zero_kol["povPercent"] = json!(0);
        zero_kol["cameraFocus"] = json!("kol");
        zero_kol["customSetting"] = json!("Sân vận động ngoài trời đường chạy tartan");
        zero_kol["density"] = json!("auto");
        apply(&mut zero_kol).unwrap();
        assert_eq!(zero_kol["creativeBrief"]["pov"], false);
        assert_eq!(zero_kol["creativeBrief"]["mainKolCount"], 0);
        assert!(zero_kol["creativeBrief"]["backgroundExtras"].as_u64().unwrap() >= 6);
        let zprompt = text(&zero_kol, "prompt", "");
        assert!(zprompt.contains("0 KOL LỘ MẶT"));
        assert!(zprompt.contains("GÓC MÁY TỰ DO"));
        assert!(zprompt.contains("đưa bàn tay"));
        assert!(zprompt.contains("diễn viên phụ"));

        let mut pov_custom = input();
        pov_custom["title"] = json!("Quả cầu đá thể thao");
        pov_custom["povPercent"] = json!(100);
        pov_custom["customSetting"] = json!("Quảng trường ngoài trời rộng rãi");
        pov_custom["density"] = json!("custom");
        pov_custom["backgroundExtras"] = json!(5);
        apply(&mut pov_custom).unwrap();
        assert_eq!(pov_custom["creativeBrief"]["backgroundExtras"], 5);
    }
    #[test]
    fn multi_age_cast_adapts_for_senior_and_family_gift_products() {
        let mut rocker = input();
        rocker["title"] = json!("Ghế bập bênh thư giãn cho người lớn tuổi");
        rocker["presetId"] = json!("family_gift_care");
        rocker["mainKolCount"] = json!(2);
        apply(&mut rocker).unwrap();
        assert_eq!(rocker["creativeBrief"]["targetAgeGroup"], "senior_family");
        let cast0 = text(&rocker["creativeBrief"]["cast"][0], "character", "");
        let cast1 = text(&rocker["creativeBrief"]["cast"][1], "character", "");
        assert!(cast0.contains("mua quà cho bố mẹ"));
        assert!(cast1.contains("61t") || cast1.contains("64t"));
        assert!(text(&rocker, "prompt", "").contains("NGƯỜI LỚN TUỔI"));

        let mut bp_solo = input();
        bp_solo["title"] = json!("Máy đo huyết áp điện tử tại nhà");
        bp_solo["mainKolCount"] = json!(1);
        apply(&mut bp_solo).unwrap();
        assert_eq!(bp_solo["creativeBrief"]["targetAgeGroup"], "senior_family");
        let solo_char = text(&bp_solo["creativeBrief"]["cast"][0], "character", "");
        assert!(solo_char.contains("62t") || solo_char.contains("60t"));
    }
    #[test]
    fn product_first_balanced_mode_enforces_action_demo_and_bans_face_closeup() {
        let mut p = input();
        p["title"] = json!("Bếp củi inox thông minh không khói");
        p["mainKolCount"] = json!(1);
        p["cameraFocus"] = json!("balanced");
        p["povPercent"] = json!(75);
        apply(&mut p).unwrap();
        assert_eq!(p["creativeBrief"]["cameraFocus"], "balanced");
        assert_eq!(p["creativeBrief"]["povPercent"], 75);
        let prompt = text(&p, "prompt", "");
        assert!(prompt.contains("TẬP TRUNG SẢN PHẨM ~65–75% TIỀN CẢNH"));
        assert!(prompt.contains("VỪA LÀM VỪA NÓI"));
        assert!(prompt.contains("CẤM CHĨA MẶT SELFIE"));
    }
    #[test]
    fn ad_ready_prompt_enforces_instrumental_bgm_and_safe_rules() {
        let mut p = input();
        p["bgmGenre"] = json!("upbeat");
        apply(&mut p).unwrap();
        assert_eq!(p["creativeBrief"]["adReady"], true);
        let prompt = text(&p, "prompt", "");
        assert!(prompt.contains("PURE INSTRUMENTAL UNDERSCORE ONLY"));
        assert!(prompt.contains("NHẠC CỤ KHÔNG LỜI"));
        assert!(prompt.contains("META PARTNERSHIP ADS & REELS COMPLIANCE"));
        assert!(prompt.contains("ZERO WATERMARKS"));
        assert!(prompt.contains("REELS SAFE FRAME"));

        let mut opt_out = input();
        opt_out["adReady"] = json!(false);
        apply(&mut opt_out).unwrap();
        assert_eq!(opt_out["creativeBrief"]["adReady"], false);
        assert!(!text(&opt_out, "prompt", "").contains("META PARTNERSHIP ADS & REELS COMPLIANCE"));
    }
}
