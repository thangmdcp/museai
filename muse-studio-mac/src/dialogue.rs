//! Timed speech for review scripts. Timing and edits are compiled locally.
use crate::{creative::CreativePlan, store::text};
use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DialogueCue {
    pub kind: String,
    pub role_id: String,
    pub start: u64,
    pub end: u64,
    pub text: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub spoken_text: String,
}

impl DialogueCue {
    pub fn spoken(&self) -> &str {
        if self.spoken_text.is_empty() {
            &self.text
        } else {
            &self.spoken_text
        }
    }
}

pub fn character_mode(explicit: &str, count: usize, pov: bool) -> Result<String> {
    let mode = if explicit.is_empty() {
        if count == 0 {
            "generated"
        } else {
            "reference"
        }
    } else {
        explicit
    };
    if !["generated", "reference"].contains(&mode) {
        bail!("Chế độ nhân vật không hợp lệ");
    }
    if !pov && mode == "reference" && count == 0 {
        bail!("Chọn ảnh KOL của bạn hoặc chuyển sang Nhân vật AI");
    }
    if mode == "generated" && count != 0 {
        bail!("Nhân vật AI chỉ nhận ảnh sản phẩm; bỏ ảnh KOL khỏi yêu cầu");
    }
    Ok(mode.into())
}

pub fn rebuild(plan: &mut CreativePlan) -> Result<()> {
    if plan.version != 4 {
        return Ok(());
    }
    plan.character_mode = character_mode(&plan.character_mode, plan.reference_cast, plan.pov)?;
    plan.drama_style = ["contrarian", "debate", "misunderstanding"][plan.hook_variant % 3].into();
    plan.dialogue_cues.clear();
    if !plan.voiceover {
        return Ok(());
    }
    let lead = if plan.reference_cast > 0 && !plan.pov {
        "kol_1"
    } else {
        "lead"
    };
    let partner = if plan.reference_cast > 1 && !plan.pov {
        Some("kol_2")
    } else if plan.supporting_cast > 0 {
        Some("support_1")
    } else {
        None
    };
    let hook_end = 3.min(plan.duration / 3).max(1);
    let cta_start = plan.duration - if plan.duration >= 10 { 3 } else { 1 };
    let reply_end = hook_end
        + if partner.is_some() && plan.duration >= 12 {
            3
        } else {
            0
        };
    if reply_end > hook_end && plan.supporting_line.trim().is_empty() {
        bail!("Cần câu phản bác ngắn cho bạn diễn sau hook");
    }
    let mut push = |kind: &str, role: &str, start: u64, end: u64, line: &str| -> Result<()> {
        if line.trim().is_empty() {
            return Ok(());
        }
        let spoken = crate::speech::vietnamese(line);
        if end <= start || spoken.split_whitespace().count() as u64 > (end - start) * 3 {
            bail!(
                "Câu {kind} quá dài cho {start}–{end}s; tối đa {} từ",
                (end.saturating_sub(start)) * 3
            );
        }
        plan.dialogue_cues.push(DialogueCue {
            kind: kind.into(),
            role_id: role.into(),
            start,
            end,
            text: line.into(),
            spoken_text: spoken,
        });
        Ok(())
    };
    if plan.hook.trim().is_empty() {
        bail!("Hook nói không được để trống");
    }
    push("hook", lead, 0, hook_end, &plan.hook)?;
    if reply_end > hook_end {
        push(
            "reply",
            partner.unwrap(),
            hook_end,
            reply_end,
            &plan.supporting_line,
        )?;
    }
    push("demo", lead, reply_end, cta_start, &plan.main_line)?;
    push("cta", lead, cta_start, plan.duration, &plan.cta)?;
    validate(plan)
}

pub fn validate(plan: &CreativePlan) -> Result<()> {
    if plan.version != 4 {
        return Ok(());
    }
    character_mode(&plan.character_mode, plan.reference_cast, plan.pov)?;
    if !plan.voiceover {
        if !plan.dialogue_cues.is_empty() {
            bail!("Chế độ không thoại không được có cue lời nói");
        }
        return Ok(());
    }
    let lead = if plan.reference_cast > 0 && !plan.pov {
        "kol_1"
    } else {
        "lead"
    };
    let Some(first) = plan.dialogue_cues.first() else {
        bail!("Thiếu lời hook mở đầu");
    };
    if first.kind != "hook"
        || first.start != 0
        || first.end > 3
        || first.role_id != lead
        || first.text != plan.hook
    {
        bail!("Người dẫn phải nói đúng hook từ giây 0, kết thúc trong 3 giây");
    }
    let mut previous = 0;
    let mut kinds = std::collections::BTreeSet::new();
    for cue in &plan.dialogue_cues {
        let role_exists = plan.roles.iter().any(|r| text(r, "id", "") == cue.role_id)
            || (plan.pov
                && (cue.role_id == "lead"
                    || (cue.role_id == "support_1" && plan.supporting_cast > 0)));
        let expected = match cue.kind.as_str() {
            "hook" => &plan.hook,
            "reply" => &plan.supporting_line,
            "demo" => &plan.main_line,
            "cta" => &plan.cta,
            _ => bail!("Loại câu thoại không hợp lệ"),
        };
        let expected_role = if cue.kind == "reply" {
            if plan.reference_cast > 1 && !plan.pov {
                "kol_2"
            } else {
                "support_1"
            }
        } else {
            lead
        };
        if !role_exists
            || cue.role_id != expected_role
            || !kinds.insert(&cue.kind)
            || cue.text != *expected
            || cue.start < previous
            || cue.end <= cue.start
            || cue.end > plan.duration
            || cue.text.trim().is_empty()
            || cue.spoken().split_whitespace().count() as u64 > (cue.end - cue.start) * 3
        {
            bail!("Cue lời thoại sai vai, chồng lời hoặc vượt thời lượng");
        }
        if !cue.spoken_text.is_empty() && cue.spoken_text != crate::speech::vietnamese(&cue.text) {
            bail!("Lời đọc không khớp thông số gốc");
        }
        previous = cue.end;
    }
    for (kind, line) in [
        ("hook", &plan.hook),
        ("demo", &plan.main_line),
        ("cta", &plan.cta),
    ] {
        if !line.trim().is_empty() && !kinds.iter().any(|k| k.as_str() == kind) {
            bail!("Thiếu cue {kind}");
        }
    }
    Ok(())
}

pub fn narration(plan: &CreativePlan) -> String {
    plan.dialogue_cues
        .iter()
        .map(|c| c.spoken())
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn script(refs: usize, voice: bool, pov: bool, duration: u64) -> CreativePlan {
        let mut plan = crate::creative::plan(&json!({"title":"Đèn sân vườn","duration":format!("{duration}s"),"referenceCast":refs,"pov":pov,"voiceover":voice,"presetId":"day_in_life"})).unwrap();
        plan.version = 4;
        plan.character_mode = if refs > 0 { "reference" } else { "generated" }.into();
        plan.hook = "Đừng mua đèn chỉ vì công suất!".into();
        plan.supporting_line = "Bật thử mới biết chứ!".into();
        plan.main_line = "Mình bật đèn rồi nhìn vùng sáng thực tế.".into();
        plan.cta = "Bạn chọn nhãn hay thử thực tế?".into();
        plan
    }
    #[test]
    fn technical_speech_keeps_original_evidence_and_counts_expanded_words() {
        let mut plan = script(0, true, false, 30);
        plan.hook = "500W chưa chắc hơn!".into();
        rebuild(&mut plan).unwrap();
        assert_eq!(plan.hook, "500W chưa chắc hơn!");
        assert_eq!(
            plan.dialogue_cues[0].spoken(),
            "năm trăm oát chưa chắc hơn!"
        );
        assert!(narration(&plan).starts_with("năm trăm oát"));
        let mut bad = plan.clone();
        bad.dialogue_cues[0].spoken_text = "năm nghìn oát chưa chắc hơn!".into();
        assert!(validate(&bad).is_err());
        plan.hook = "Đừng mua đèn sân chỉ vì ghi 500W.".into();
        assert!(rebuild(&mut plan).is_err());
        // Old submitted snapshots deserialize and keep their original spoken text.
        let old: DialogueCue = serde_json::from_value(
            json!({"kind":"hook","roleId":"lead","start":0,"end":3,"text":"500W"}),
        )
        .unwrap();
        assert_eq!(old.spoken(), "500W");
    }
    #[test]
    fn speech_starts_at_zero_with_the_correct_presenter_and_reply() {
        for refs in [0, 1, 2, 3] {
            for duration in [15, 30, 40, 60] {
                let mut plan = script(refs, true, false, duration);
                rebuild(&mut plan).unwrap();
                assert_eq!(plan.dialogue_cues[0].start, 0);
                assert_eq!(plan.dialogue_cues[0].end, 3);
                assert_eq!(
                    plan.dialogue_cues[0].role_id,
                    if refs == 0 { "lead" } else { "kol_1" }
                );
                assert!(plan.dialogue_cues.iter().any(|c| c.kind == "reply"));
                assert_eq!(plan.dialogue_cues.last().unwrap().end, duration);
                assert!(narration(&plan).starts_with(&plan.hook));
            }
        }
    }
    #[test]
    fn edits_rebuild_locally_and_reject_delays_overlap_or_wrong_words() {
        let mut plan = script(0, true, false, 30);
        rebuild(&mut plan).unwrap();
        let mut bad = plan.clone();
        bad.dialogue_cues[0].start = 1;
        assert!(validate(&bad).is_err());
        let mut bad = plan.clone();
        bad.dialogue_cues[1].text = "Đèn 500W".into();
        assert!(validate(&bad).is_err());
        let mut bad = plan.clone();
        bad.dialogue_cues[1].start = 0;
        assert!(validate(&bad).is_err());
        plan.hook = "Đèn đắt chưa chắc hợp sân bạn!".into();
        rebuild(&mut plan).unwrap();
        assert_eq!(plan.dialogue_cues[0].text, plan.hook);
        plan.hook =
            "Đừng mua một chiếc đèn chỉ vì nhìn nhãn công suất rất lớn và bạn nghĩ nó sáng hơn"
                .into();
        assert!(rebuild(&mut plan).is_err());
    }
    #[test]
    fn generated_mode_rejects_hidden_reference_fallback_and_pov_keeps_no_face() {
        assert!(character_mode("generated", 1, false).is_err());
        assert!(character_mode("reference", 0, false).is_err());
        assert_eq!(character_mode("", 0, false).unwrap(), "generated");
        let mut plan = script(0, true, true, 30);
        rebuild(&mut plan).unwrap();
        assert!(plan.roles.is_empty());
        assert_eq!(plan.dialogue_cues[0].role_id, "lead");
        let mut silent = script(0, false, false, 30);
        rebuild(&mut silent).unwrap();
        assert!(silent.dialogue_cues.is_empty());
    }
}
