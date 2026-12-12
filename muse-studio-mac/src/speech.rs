//! Deterministic Vietnamese pronunciation for spoken dialogue, never product metadata.
const DIGITS: [&str; 10] = [
    "không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín",
];

fn triple(n: u64, full: bool) -> String {
    let (h, t, u) = (n / 100, n / 10 % 10, n % 10);
    let mut words = vec![];
    if h > 0 || full {
        words.extend([DIGITS[h as usize], "trăm"]);
    }
    if t > 1 {
        words.extend([DIGITS[t as usize], "mươi"]);
    } else if t == 1 {
        words.push("mười");
    } else if u > 0 && (h > 0 || full) {
        words.push("lẻ");
    }
    if u > 0 {
        words.push(match (t, u) {
            (2.., 1) => "mốt",
            (1.., 5) => "lăm",
            _ => DIGITS[u as usize],
        });
    }
    words.join(" ")
}
fn integer(raw: &str) -> String {
    let Ok(mut n) = raw.parse::<u64>() else {
        return raw
            .chars()
            .filter_map(|c| c.to_digit(10).map(|d| DIGITS[d as usize]))
            .collect::<Vec<_>>()
            .join(" ");
    };
    if n == 0 {
        return "không".into();
    }
    if n >= 1_000_000_000_000 {
        return raw
            .chars()
            .filter_map(|c| c.to_digit(10).map(|d| DIGITS[d as usize]))
            .collect::<Vec<_>>()
            .join(" ");
    }
    let mut groups = vec![];
    while n > 0 {
        groups.push(n % 1000);
        n /= 1000;
    }
    let mut out = vec![];
    for i in (0..groups.len()).rev() {
        if groups[i] == 0 {
            continue;
        }
        out.push(triple(groups[i], i < groups.len() - 1 && groups[i] < 100));
        if i > 0 {
            out.push(["", "nghìn", "triệu", "tỷ"][i].into());
        }
    }
    out.join(" ")
}
fn number(raw: &str) -> String {
    let parts: Vec<_> = raw.split(['.', ',']).collect();
    if parts.len() > 1 && parts[0].len() <= 3 && parts[1..].iter().all(|p| p.len() == 3) {
        return integer(&parts.join(""));
    }
    if parts.len() == 2 {
        if parts[1].len() >= 2 && parts[1].chars().all(|c| c == '0') {
            return integer(parts[0]);
        }
        let frac = if parts[1].len() >= 2 {
            parts[1].trim_end_matches('0')
        } else {
            parts[1]
        };
        if frac.is_empty() {
            return integer(parts[0]);
        }
        return format!(
            "{} phẩy {}",
            integer(parts[0]),
            frac.chars()
                .filter_map(|c| c.to_digit(10).map(|d| DIGITS[d as usize]))
                .collect::<Vec<_>>()
                .join(" ")
        );
    }
    integer(raw)
}

fn word_pronunciation(token: &str) -> Option<&'static str> {
    match token.to_ascii_lowercase().as_str() {
        // Electrical & electronic word/misspelled variants (ASCII exact; preserves Vietnamese diacritics like "vốn")
        "watt" | "watts" | "wath" | "waths" => Some("oát"),
        "volt" | "volts" | "von" | "vons" => Some("vôn"),
        "ampere" | "amperes" | "ampe" | "amp" | "amps" => Some("am pe"),
        "ohm" | "ohms" => Some("ôm"),
        "hertz" => Some("héc"),
        "lumen" | "lumens" => Some("lu men"),
        "kwh" => Some("ki lô oát giờ"),
        "kw" => Some("ki lô oát"),
        "mah" => Some("mi li am pe giờ"),
        // Common mixed English-Vietnamese loanwords
        "led" => Some("lét"),
        "oled" => Some("ô lét"),
        "amoled" => Some("a mô lét"),
        "noel" => Some("nô en"),
        "usb" => Some("u ét bê"),
        "hdmi" => Some("hát đê mờ i"),
        "rgb" => Some("rờ gờ bê"),
        "wifi" | "wi-fi" => Some("oai phai"),
        "bluetooth" => Some("bờ lu tút"),
        "type-c" => Some("tai xi"),
        _ => match token {
            "AC" => Some("a xê"),
            "DC" => Some("đê xê"),
            "Ω" => Some("ôm"),
            _ => None,
        },
    }
}

pub fn vietnamese(text: &str) -> String {
    // Longest unit first; matching has word boundaries so model IDs remain intact.
    let units = [
        ("mAh", "mi li am pe giờ"),
        ("kWh", "ki lô oát giờ"),
        ("mWh", "mi li oát giờ"),
        ("kVA", "ki lô vôn am pe"),
        ("kW", "ki lô oát"),
        ("mW", "mi li oát"),
        ("Wh", "oát giờ"),
        ("Ah", "am pe giờ"),
        ("kV", "ki lô vôn"),
        ("mV", "mi li vôn"),
        ("mA", "mi li am pe"),
        ("VA", "vôn am pe"),
        ("mm", "mi li mét"),
        ("cm", "xen ti mét"),
        ("kg", "ki lô gam"),
        ("ml", "mi li lít"),
        ("GHz", "gi ga héc"),
        ("MHz", "mê ga héc"),
        ("kHz", "ki lô héc"),
        ("Hz", "héc"),
        ("kΩ", "ki lô ôm"),
        ("MΩ", "mê ga ôm"),
        ("uF", "mi crô fa ra"),
        ("µF", "mi crô fa ra"),
        ("μF", "mi crô fa ra"),
        ("GB", "ghi ga bai"),
        ("MB", "mê ga bai"),
        ("TB", "tê ra bai"),
        ("°C", "độ xê"),
        ("°K", "độ ca"),
        ("lumens", "lu men"),
        ("lumen", "lu men"),
        ("lm", "lu men"),
        ("waths", "oát"),
        ("wath", "oát"),
        ("watts", "oát"),
        ("watt", "oát"),
        ("volts", "vôn"),
        ("volt", "vôn"),
        ("vons", "vôn"),
        ("von", "vôn"),
        ("amperes", "am pe"),
        ("ampere", "am pe"),
        ("ampe", "am pe"),
        ("amps", "am pe"),
        ("amp", "am pe"),
        ("ohms", "ôm"),
        ("ohm", "ôm"),
        ("hertz", "héc"),
        ("vnđ", "đồng"),
        ("vnd", "đồng"),
        ("đ", "đồng"),
        ("Ω", "ôm"),
        ("W", "oát"),
        ("V", "vôn"),
        ("A", "am pe"),
        ("m", "mét"),
        ("g", "gam"),
        ("l", "lít"),
        ("h", "giờ"),
        ("s", "giây"),
        ("%", "phần trăm"),
    ];
    let phrases = [("type-c", "tai xi"), ("type c", "tai xi"), ("wi-fi", "oai phai")];
    let mut out = String::new();
    let mut at = 0;
    while at < text.len() {
        let tail = &text[at..];
        let c = tail.chars().next().unwrap();
        let boundary = at == 0 || !text[..at].chars().next_back().unwrap().is_alphanumeric();
        if boundary {
            if let Some((phrase, spoken)) = phrases.iter().find(|(p, _)| {
                tail.get(..p.len()).is_some_and(|s| s.eq_ignore_ascii_case(p))
                    && tail[p.len()..].chars().next().is_none_or(|ch| !ch.is_alphanumeric())
            }) {
                out.push_str(spoken);
                at += phrase.len();
                continue;
            }
        }
        if boundary
            && tail.len() >= 3
            && tail.get(..2).is_some_and(|s| s.eq_ignore_ascii_case("IP"))
            && tail.as_bytes()[2].is_ascii_digit()
        {
            let len = 2 + tail[2..].bytes().take_while(u8::is_ascii_digit).count();
            if tail[len..]
                .chars()
                .next()
                .is_none_or(|c| !c.is_alphanumeric())
            {
                out.push_str("ai pi ");
                out.push_str(&integer(&tail[2..len]));
                at += len;
                continue;
            }
        }
        if boundary && c.is_ascii_digit() {
            let mut end = at + c.len_utf8();
            while end < text.len() {
                let ch = text[end..].chars().next().unwrap();
                if ch.is_ascii_digit()
                    || ((ch == '.' || ch == ',')
                        && text[end + 1..].starts_with(|c: char| c.is_ascii_digit()))
                {
                    end += 1;
                } else {
                    break;
                }
            }
            let after = &text[end..];
            let trimmed = after.trim_start();
            let gap = after.len() - trimmed.len();
            if trimmed.starts_with('k')
                && trimmed[1..].chars().next().is_none_or(|ch| !ch.is_alphanumeric())
            {
                if let Ok(base) = text[at..end].replace(['.', ','], "").parse::<u64>() {
                    if let Some(scaled) = base.checked_mul(1000) {
                        out.push_str(&integer(&scaled.to_string()));
                        at = end + gap + 1;
                        continue;
                    }
                }
            }
            let unit = units.iter().find(|(key, _)| {
                trimmed
                    .get(..key.len())
                    .is_some_and(|s| s.eq_ignore_ascii_case(key))
                    && trimmed[key.len()..]
                        .chars()
                        .next()
                        .is_none_or(|c| !c.is_alphanumeric())
            });
            if let Some((key, spoken)) = unit {
                out.push_str(&number(&text[at..end]));
                out.push(' ');
                out.push_str(spoken);
                at = end + gap + key.len();
                continue;
            }
            if after.chars().next().is_none_or(|c| !c.is_alphanumeric()) {
                out.push_str(&number(&text[at..end]));
                at = end;
                continue;
            }
        }
        if boundary && (c.is_ascii_alphabetic() || c == 'Ω') {
            let len = if c == 'Ω' {
                c.len_utf8()
            } else {
                tail.bytes().take_while(|b| b.is_ascii_alphanumeric()).count()
            };
            let tok = &tail[..len];
            let next_ok = tail[len..].chars().next().is_none_or(|ch| !ch.is_alphanumeric());
            if next_ok {
                if let Some(spoken) = word_pronunciation(tok) {
                    out.push_str(spoken);
                    at += len;
                    continue;
                }
            }
        }
        out.push(c);
        at += c.len_utf8();
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn technical_units_and_numbers_are_spoken_not_spelled() {
        for (raw, spoken) in [
            ("500W", "năm trăm oát"),
            ("500 W", "năm trăm oát"),
            ("500 Wath", "năm trăm oát"),
            ("500 Watt", "năm trăm oát"),
            ("220V", "hai trăm hai mươi vôn"),
            ("220 Von", "hai trăm hai mươi vôn"),
            ("220 Volt", "hai trăm hai mươi vôn"),
            ("10 Ampe", "mười am pe"),
            ("5 Ampere", "năm am pe"),
            ("500mA", "năm trăm mi li am pe"),
            ("10Ω", "mười ôm"),
            ("8 Ohm", "tám ôm"),
            ("2,5kg", "hai phẩy năm ki lô gam"),
            ("1.5kW", "một phẩy năm ki lô oát"),
            ("12.00V", "mười hai vôn"),
            ("1.50kg", "một phẩy năm ki lô gam"),
            ("20.000mAh", "hai mươi nghìn mi li am pe giờ"),
            ("100.000", "một trăm nghìn"),
            ("105.000", "một trăm lẻ năm nghìn"),
            ("250.500", "hai trăm năm mươi nghìn năm trăm"),
            ("1.050", "một nghìn không trăm năm mươi"),
            ("100k", "một trăm nghìn"),
            ("150.000đ", "một trăm năm mươi nghìn đồng"),
            ("IP68", "ai pi sáu mươi tám"),
            ("30%", "ba mươi phần trăm"),
            ("10–12h", "mười–mười hai giờ"),
            ("24 tháng", "hai mươi bốn tháng"),
            ("105W", "một trăm lẻ năm oát"),
        ] {
            assert_eq!(vietnamese(raw), spoken, "{raw}");
        }
    }
    #[test]
    fn mixed_vietnamese_english_and_electrical_terms_are_natural_and_idempotent() {
        let cases = [
            ("Đèn LED trang trí Noel 10M", "Đèn lét trang trí nô en mười mét"),
            ("Cổng USB, RGB, Wi-Fi và Bluetooth Type-C", "Cổng u ét bê, rờ gờ bê, oai phai và bờ lu tút tai xi"),
            ("Nguồn DC 12V và điện AC 220V 50Hz", "Nguồn đê xê mười hai vôn và điện a xê hai trăm hai mươi vôn năm mươi héc"),
            ("Vốn 100.000 không đổi chữ vốn", "Vốn một trăm nghìn không đổi chữ vốn"),
        ];
        for (raw, expected) in cases {
            let spoken = vietnamese(raw);
            assert_eq!(spoken, expected, "{raw}");
            assert_eq!(vietnamese(&spoken), spoken, "not idempotent: {spoken}");
        }
    }
    #[test]
    fn pronunciation_preserves_model_ids_prose_and_is_idempotent() {
        let raw = "ATH B20 X5C 500W, đừng đoán độ sáng!";
        let spoken = vietnamese(raw);
        assert_eq!(spoken, "ATH B20 X5C năm trăm oát, đừng đoán độ sáng!");
        assert_eq!(vietnamese(&spoken), spoken);
        assert_eq!(vietnamese("Đèn và pin"), "Đèn và pin");
    }
}
