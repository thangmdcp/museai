export const NICHE_OPTIONS = [
  { id: "mom_baby_toys", label: "Mẹ & Bé, Đồ Chơi & Trẻ Em", short: "Mẹ & Bé", icon: "🍼" },
  { id: "furniture_storage", label: "Nội thất, Giường ngủ & Lưu trữ", short: "Nội thất", icon: "📚" },
  { id: "vehicles_tools", label: "Xe cộ & Dụng cụ", short: "Xe & Dụng cụ", icon: "🏍️" },
  { id: "home_appliances", label: "Thiết bị gia dụng & Bếp", short: "Gia dụng & Bếp", icon: "🍳" },
  { id: "gardening_plants", label: "Cây cảnh & Làm vườn", short: "Cây cảnh & Vườn", icon: "🌱" },
  { id: "beauty_cosmetics", label: "Mỹ phẩm & Skincare", short: "Mỹ phẩm", icon: "💄" },
  { id: "tech_gadgets", label: "Công nghệ & Phụ kiện", short: "Công nghệ", icon: "⚡" },
  { id: "sports_fitness", label: "Thể thao & Vận động", short: "Thể thao", icon: "🏋️" },
  { id: "fashion_apparel", label: "Thời trang & Phụ kiện", short: "Thời trang", icon: "👗" },
  { id: "food_beverage", label: "Thực phẩm & Đồ ăn vặt", short: "Thực phẩm", icon: "🍔" },
  { id: "general_lifestyle", label: "Đời sống & Tiện ích", short: "Đời sống", icon: "📦" },
]

const WORD_CHAR_RE = new RegExp("[\\p{L}\\p{N}]", "u")

export function containsWholeTerm(haystackLower: string, term: string): boolean {
  let start = 0
  while (start < haystackLower.length) {
    const pos = haystackLower.indexOf(term, start)
    if (pos === -1) return false
    const beforeChar = pos > 0 ? haystackLower[pos - 1] : ""
    const afterIdx = pos + term.length
    const afterChar = afterIdx < haystackLower.length ? haystackLower[afterIdx] : ""
    const beforeOk = !beforeChar || !WORD_CHAR_RE.test(beforeChar)
    const afterOk = !afterChar || !WORD_CHAR_RE.test(afterChar)
    if (beforeOk && afterOk) return true
    start = pos + 1
  }
  return false
}

function hasAnyTerm(lower: string, terms: string[]): boolean {
  return terms.some((t) => containsWholeTerm(lower, t))
}

function classifyNicheText(lower: string): string {
  if (!lower.trim()) return "general_lifestyle"

  if (
    !containsWholeTerm(lower, "thảm yoga") &&
    hasAnyTerm(lower, [
      "kệ sách", "tủ sách", "giá sách", "kệ để đồ", "kệ đa năng", "kệ ngăn kéo",
      "tủ nhựa", "tủ quần áo", "tủ đựng", "tủ giày", "giá giày", "kệ giày",
      "kệ bếp", "khay ngăn kéo", "hộp sắp xếp", "giá để", "bàn học", "bookshelf", "organizer",
      "sofa", "ghế sofa", "ghế bập bênh", "ghế lười", "bàn trà",
      "gối ngủ", "gối công thái học", "gối memory foam", "gối tựa", "gối cổ", "gối nằm",
      "memory foam", "nệm ngủ", "nệm cao su", "chăn ga", "giường ngủ",
    ])
  ) {
    return "furniture_storage"
  }

  const isMomBabyToy =
    (hasAnyTerm(lower, [
      "xe tập đi", "xe đẩy", "đồ chơi", "cho bé", "trẻ em", "em bé", "sơ sinh",
      "bỉm", "tã", "bình sữa", "gặm nướu", "lego", "thú bông", "gấu bông",
      "montessori", "toy", "kid", "walker", "stroller", "núm ti",
      "ghế ăn dặm", "yếm cho bé", "yếm ăn dặm", "nôi", "cũi", "máy hút sữa", "tiệt trùng bình sữa",
      "xúc xắc", "lục lạc", "xếp hình", "búp bê", "đồ chơi gỗ", "thảm chơi cho bé",
      "ngựa bập bênh", "bình tập uống", "chậu tắm bé",
    ]) ||
      (containsWholeTerm(lower, "baby") && !containsWholeTerm(lower, "babydoll"))) &&
    !containsWholeTerm(lower, "váy babydoll") &&
    !containsWholeTerm(lower, "đầm babydoll")

  if (isMomBabyToy) {
    return "mom_baby_toys"
  }

  if (
    hasAnyTerm(lower, [
      "cây cảnh", "kéo tỉa", "cắt cành", "nông cụ", "bình tưới", "phân bón",
      "hạt giống", "chậu cây", "sen đá", "cây kiểng", "bonsai", "làm vườn",
      "vườn", "cuốc", "xẻng", "gardening", "plant", "shears", "pruner", "flower",
      "cây cối", "trồng cây", "máy cắt cỏ", "cắt cỏ", "đất trồng", "giá thể", "vòi tưới", "tỉa cành",
    ])
  ) {
    return "gardening_plants"
  }

  if (
    hasAnyTerm(lower, [
      "baga", "ba ga", "gác ba ga", "gac ba ga", "giá chở hàng", "chở hàng", "cảng sau",
      "xe máy", "xe đạp điện", "ô tô", "xe hơi", "xe tải", "mũ bảo hiểm", "nón bảo hiểm",
      "gương xe", "bơm lốp", "khóa đĩa", "bạt phủ xe", "chắn bùn", "dầu nhớt", "camera hành trình",
      "bút thử điện", "tuốc nơ vít", "tua vít", "máy khoan", "máy mài", "máy hàn",
      "cờ lê", "mỏ lết", "kìm điện", "kìm cắt", "thước kẹp", "thước dây", "súng bắn keo",
      "dụng cụ sửa chữa", "bộ dụng cụ",
    ])
  ) {
    return "vehicles_tools"
  }

  if (
    hasAnyTerm(lower, [
      "nồi", "bếp", "lò nướng", "nồi chiên", "máy hút bụi", "máy giặt", "tủ lạnh",
      "máy xay", "ấm siêu tốc", "bàn ủi", "bàn là", "máy tăm nước", "máy lọc không khí",
      "máy hút ẩm", "máy cạo râu", "máy sấy tóc", "máy làm sữa hạt", "robot hút bụi",
      "appliance", "blender", "cooker", "vacuum", "grill", "fryer",
      "bếp nướng", "lẩu nướng", "ấm đun", "lau nhà", "nồi cơm",
    ])
  ) {
    return "home_appliances"
  }

  if (
    hasAnyTerm(lower, [
      "son", "serum", "kem dưỡng", "sữa rửa mặt", "nước tẩy trang", "kem chống nắng",
      "toner", "mascara", "nước hoa", "dầu gội", "sữa tắm", "dưỡng ẩm", "mặt nạ",
      "trang điểm", "skincare", "cosmetics", "lipstick", "lotion", "cleanser", "retinol",
    ])
  ) {
    return "beauty_cosmetics"
  }

  if (
    hasAnyTerm(lower, [
      "tai nghe", "bluetooth", "loa", "loa bluetooth", "sạc dự phòng", "củ sạc", "cáp sạc",
      "chuột máy tính", "chuột không dây", "bàn phím", "bàn phím cơ", "điện thoại",
      "pin dự phòng", "smartwatch", "đồng hồ thông minh", "laptop", "usb", "hub",
      "webcam", "headphone", "earphone", "keyboard", "mouse", "speaker", "charger", "gadget", "boombox",
      "đèn led rgb", "đèn led", "dây đèn led", "dây đèn", "đèn đom đóm", "đèn trang trí",
      "đèn nháy", "đèn rèm", "quấn cây thông", "trang trí giáng sinh", "đèn bàn", "đèn ngủ",
    ])
  ) {
    return "tech_gadgets"
  }

  if (
    hasAnyTerm(lower, [
      "con lăn", "tập bụng", "tập cơ", "máy chạy bộ", "chạy bộ", "giày chạy bộ", "giày thể thao",
      "xà đơn", "ghế tập", "bóng tập", "xe đạp tập", "tập gym", "gym", "thể thao", "yoga",
      "thảm yoga", "quả tạ", "tạ tay", "tạ đơn", "tạ đòn", "tập tạ",
      "bình nước thể thao", "quần tập", "áo tập",
      "dây nhảy", "nhảy dây", "đá cầu", "quả cầu đá", "cầu lông", "vợt cầu lông",
      "bóng đá", "bóng rổ", "vợt pickleball", "pickleball", "fitness", "workout", "sport",
      "treadmill", "ab roller", "ab wheel", "running shoes", "jump rope",
    ])
  ) {
    return "sports_fitness"
  }

  const isLightingOrCraft = hasAnyTerm(lower, [
    "đèn", "led", "dây đồng", "cây thông", "chuỗi hạt", "vòng hạt", "hạt cườm", "hạt xốp", "hạt nở",
  ])

  if (
    !isLightingOrCraft &&
    hasAnyTerm(lower, [
      "ăn vặt", "bánh", "kẹo", "trà", "cà phê",
      "hạt điều", "hạt dẻ", "hạt macca", "hạt óc chó", "hạt hướng dương", "hạt chia", "hạt sen",
      "ngũ cốc hạt", "hạt dinh dưỡng", "hạt đậu", "hạt sấy", "hạt bí", "hạt dưa",
      "khô bò", "khô gà", "muối tôm", "snack", "bánh tráng", "mì gói", "gia vị", "đồ ăn", "nước ép",
      "food", "drink", "beverage", "chocolate", "socola",
    ])
  ) {
    return "food_beverage"
  }

  if (
    hasAnyTerm(lower, [
      "áo", "quần", "váy", "đầm", "chân váy", "áo khoác", "hoodie", "thun lạnh", "set bộ", "bộ đồ",
      "túi xách", "ví da", "ví nam", "ví nữ", "ví cầm tay", "bóp ví",
      "giày", "sandal", "sneaker", "tất chân", "tất cổ", "đôi tất", "tất vớ", "vớ chân",
      "mũ lưỡi trai", "nón kết", "babydoll", "dress", "shirt", "pants", "shoes", "jacket",
    ])
  ) {
    return "fashion_apparel"
  }

  return "general_lifestyle"
}

export function detectClientNiche(title?: string, desc?: string, specs?: string): string {
  // Stage 1: Scan title (+ technical specs) first so marketing fluff inside description
  // (e.g. "ngồi uống cà phê", "tháo lắp", "tại nhà") cannot hijack the real category.
  const primary = `${title || ""} ${specs || ""}`.normalize("NFC").toLowerCase()
  const primaryHit = classifyNicheText(primary)
  if (primaryHit !== "general_lifestyle") {
    return primaryHit
  }

  // Stage 2: Fall back to description only when title + specs are generic.
  const secondary = `${title || ""} ${desc || ""} ${specs || ""}`.normalize("NFC").toLowerCase()
  return classifyNicheText(secondary)
}
