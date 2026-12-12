"use client"

import creativePresets from "@/lib/creative-presets.json"
import React, { useState, useEffect, useRef, useCallback, useMemo } from "react"
import {
  Sparkles,
  Search,
  Upload,
  Copy,
  Play,
  Pause,
  Trash2,
  SlidersHorizontal,
  Filter,
  CheckSquare,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Film,
  Zap,
  ArrowRight,
  RefreshCw,
  Plus,
  FileText,
  ChevronDown,
  ChevronUp,
  Check,
  Square,
  Layers,
  Maximize2,
  ExternalLink,
  Users2,
  ArrowRightLeft,
  User,
  UserCheck,
  X,
  FolderOpen,
  Clock,
  Eye,
  EyeOff,
  ScrollText,
  Dice5,
  Download,
  Info,
  LayoutGrid,
  Table as TableIcon,
  MapPin,
} from "lucide-react"
import { Progress } from "@/components/ui/progress"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { ShopeeIcon } from "@/components/icons/SocialIcons"
import { StudioRowCard } from "@/components/StudioRowCard"
import { api, BatchRow, Account, MediaItem, CreativeInput, AiGenderMix } from "@/lib/api"
import { NICHE_OPTIONS, detectClientNiche } from "@/lib/niche"
import { createRowsResource, rowCharacterMode, rowCharacterImages, generatedCharacters, findStudioVideoTask, canRecoverRow, recoverBatch, applyRecoveryResult, reconcileCompletedRow, RecoveryItem, selectSmartShopeeImages, ImportedShopeeProduct, maxProductImagesForKol, capProductImagesForLimit } from "@/lib/studio-session"

export { NICHE_OPTIONS, detectClientNiche }

const kolImageUrl = (kolId: string) => `/admin/kol-image/${encodeURIComponent(kolId)}`

interface TabStudioProps {
  isActive?: boolean
  accounts: Account[]
  mediaList?: MediaItem[]
  onStartRender: () => void
  onTabChange: (tab: string) => void
  onRegisterBatchAction?: (action: {
    startRender: () => void
    videoCount: number
    isRendering: boolean
  }) => void
  onRowsChange?: (rows: BatchRow[]) => void
  importedBatchRequest?: {
    id: number
    items: ImportedShopeeProduct[]
    videoCount: number
  } | null
}

export const LANGUAGE_OPTIONS = [
  { id: "vi", name: "Tiếng Việt (Vietnamese)", shortName: "Tiếng Việt", flag: "🇻🇳" },
  { id: "en", name: "Tiếng Anh - US (English)", shortName: "English (US)", flag: "🇺🇸" },
  { id: "en_uk", name: "Tiếng Anh - UK (British English)", shortName: "English (UK)", flag: "🇬🇧" },
  { id: "zh", name: "Tiếng Trung (Chinese - Mandarin)", shortName: "中文 (Chinese)", flag: "🇨🇳" },
  { id: "ja", name: "Tiếng Nhật (Japanese)", shortName: "日本語", flag: "🇯🇵" },
  { id: "ko", name: "Tiếng Hàn (Korean)", shortName: "한국어", flag: "🇰🇷" },
  { id: "th", name: "Tiếng Thái (Thai)", shortName: "ภาษาไทย", flag: "🇹🇭" },
  { id: "ms", name: "Tiếng Malaysia (Bahasa Melayu)", shortName: "Bahasa Melayu", flag: "🇲🇾" },
  { id: "id", name: "Tiếng Indonesia (Bahasa)", shortName: "Bahasa Indo", flag: "🇮🇩" },
  { id: "fr", name: "Tiếng Pháp (Français)", shortName: "Français", flag: "🇫🇷" },
  { id: "es", name: "Tiếng Tây Ban Nha (Español)", shortName: "Español", flag: "🇪🇸" },
  { id: "de", name: "Tiếng Đức (Deutsch)", shortName: "Deutsch", flag: "🇩🇪" },
  { id: "ru", name: "Tiếng Nga (Русский)", shortName: "Русский", flag: "🇷🇺" },
  { id: "pt", name: "Tiếng Bồ Đào Nha (Português)", shortName: "Português", flag: "🇧🇷" },
  { id: "ar", name: "Tiếng Ả Rập (العربية)", shortName: "العربية", flag: "🇸🇦" },
]

export interface ExtractedProduct {
  id: string
  url: string
  title: string
  price?: string
  images: string[]
  selectedImage: string
  selectedImages: string[]
  description?: string
  attributes?: Array<{ name: string; value: string }>
  specs_text?: string
}

export interface KolItem {
  id: string
  name: string
  image: string
  created_at: number
  voiceSample?: string
  voicePreset?: string
}

const REVIEW_PRESETS = creativePresets
const AUTO_PRESET_NAME = "✨ Tự động theo SP"
const AUTO_PRESET_DESC = "Tự động chọn kịch bản phù hợp nhất với từng sản phẩm (theo ngành hàng, thông số, thoại & số KOL)."

const SETTING_SUGGESTION_CHIPS = [
  "🏭 Kho sản xuất, nhà máy công nghiệp có nhiều công nhân làm việc và nhiều sản phẩm cùng mẫu đang review",
  "📦 Kho đóng đơn tấp nập, chồng hộp hàng và nhiều sản phẩm cùng mẫu chờ giao",
  "🏟️ Sân vận động ngoài trời, đường chạy tartan thoáng rộng, ánh nắng tự nhiên",
  "🌳 Công viên cây xanh buổi sáng, lối đi bộ thoáng rộng có người tập thể dục",
  "🏙️ Quảng trường ngoài trời rộng rãi, không gian mở có người dạo chơi & vận động",
  "🪑 Phòng sinh hoạt gia đình ấm cúng, ghế thư giãn đón nắng nhẹ cho người lớn tuổi",
  "🛏️ Phòng ngủ hiện đại cạnh tủ đồ, ánh sáng tự nhiên gọn gàng",
  "🏠 Phòng khách chung cư hiện đại, ấm cúng",
  "🍳 Bếp gia đình cao cấp, mặt đá hoa cương",
  "🌿 Sân vườn xanh mát ngoài trời, đón nắng tự nhiên",
  "🏢 Bàn làm việc công nghệ hiện đại, setup tối giản",
  "🚗 Gara sửa xe chuyên nghiệp, xưởng cơ khí",
  "🛍️ Siêu thị / Trung tâm thương mại sầm uất",
  "📸 Studio tối giản phông sáng, ánh sáng điện ảnh",
  "☕ Quán cafe sang trọng phong cách tối giản",
  "🛣️ Đường phố phong cách, nhiều người qua lại",
  "🛁 Phòng tắm sang trọng, lát đá cẩm thạch trắng",
  "🏋️ Phòng tập gym thể thao hiện đại, năng động",
  "🧸 Phòng ngủ trẻ em ấm áp, nhiều màu sắc",
  "👗 Phòng thử đồ boutique thời trang cao cấp",
]

function SettingSuggestionGrid({
  onSelect,
}: {
  onSelect: (settingText: string) => void
}) {
  return (
    <div>
      <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1.5">
        Gợi ý bối cảnh nhanh:
      </span>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
        {SETTING_SUGGESTION_CHIPS.map((chip) => {
          const splitIdx = chip.indexOf(" ")
          const chipIcon = splitIdx > 0 ? chip.slice(0, splitIdx) : "📍"
          const chipText = splitIdx > 0 ? chip.slice(splitIdx + 1) : chip
          return (
            <button
              key={chip}
              type="button"
              title={chip}
              onClick={() => onSelect(chipText)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 text-slate-700 text-[11px] font-medium flex items-center gap-1.5 text-left min-w-0 w-full transition-colors cursor-pointer"
            >
              <span className="shrink-0 leading-none">{chipIcon}</span>
              <span className="truncate flex-1">{chipText}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

const BGM_GENRE_OPTIONS = [
  { id: "auto", label: "✨ Tự động (SP · Bối cảnh · Kịch bản)" },
  { id: "upbeat", label: "⚡ Sôi động / TikTok Trendy" },
  { id: "lofi", label: "☕ Lofi / Acoustic nhẹ nhàng" },
  { id: "luxury", label: "💎 Sang trọng / Cinematic" },
  { id: "dramatic", label: "🔥 Kịch tính / Drama & Khan hiếm" },
  { id: "festive", label: "🎄 Lễ hội / Tết & Noel" },
  { id: "off", label: "🔇 Tắt nhạc nền" },
]

export const VOICE_PRESETS = [
  {
    id: "nu_reviewer",
    name: "Nữ Reviewer Hào Hứng",
    badge: "TikTok Hot",
    desc: "Giọng nữ năng động, trẻ trung, truyền cảm, hợp mỹ phẩm & thời trang",
    defaultEngine: "f5" as const,
  },
  {
    id: "nu_tram_am",
    name: "Nữ Trầm Ấm",
    badge: "Mẹ & Bé",
    desc: "Giọng nữ trầm ấm, nhẹ nhàng, hợp sản phẩm mẹ & bé, chăm sóc sức khỏe",
    defaultEngine: "f5" as const,
  },
  {
    id: "nam_boc_hop",
    name: "Nam Bóc Hộp Năng Động",
    badge: "Unbox",
    desc: "Giọng nam dứt khoát, tự tin, hợp đồ chơi, công nghệ, gia dụng thông minh",
    defaultEngine: "f5" as const,
  },
  {
    id: "hoai_my",
    name: "Microsoft Hoài My",
    badge: "Chuẩn MC",
    desc: "Giọng đọc chuẩn đài truyền hình, phát âm số và tên hãng cực chuẩn",
    defaultEngine: "edge" as const,
  },
  {
    id: "nam_minh",
    name: "Microsoft Nam Minh",
    badge: "Trầm Lắng",
    desc: "Giọng nam truyền cảm chuẩn miền Bắc",
    defaultEngine: "edge" as const,
  },
]

export const TabStudio: React.FC<TabStudioProps> = ({
  isActive = true,
  accounts,
  mediaList = [],
  onStartRender,
  onTabChange,
  onRegisterBatchAction,
  onRowsChange,
  importedBatchRequest,
}) => {
  // Input Links
  const [errorToast, setErrorToast] = useState<{
    id: string
    row: BatchRow
    message: string
    nonce: number
  } | null>(null)
  const errorToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const dismissErrorToast = useCallback(() => {
    if (errorToastTimerRef.current) {
      clearTimeout(errorToastTimerRef.current)
      errorToastTimerRef.current = null
    }
    setErrorToast(null)
  }, [])

  const showErrorToast = useCallback((row: BatchRow) => {
    if (errorToastTimerRef.current) {
      clearTimeout(errorToastTimerRef.current)
    }
    const message = row.errorMsg || "Chưa nhận được video hoàn chỉnh từ Muse."
    setErrorToast({ id: row.id, row, message, nonce: Date.now() })
    errorToastTimerRef.current = setTimeout(() => {
      setErrorToast(null)
      errorToastTimerRef.current = null
    }, 3000)
  }, [])

  useEffect(() => {
    return () => {
      if (errorToastTimerRef.current) clearTimeout(errorToastTimerRef.current)
    }
  }, [])
  const [recoveryItems, setRecoveryItems] = useState<RecoveryItem[]>([])
  const [recoveryIncluded, setRecoveryIncluded] = useState<string[]>([])
  const [recoveryError, setRecoveryError] = useState("")
  const [recoveryBusy, setRecoveryBusy] = useState(false)
  const recoveryLock = useRef(false)
  const [linksText, setLinksText] = useState("")
  const [isExtracting, setIsExtracting] = useState(false)
  const [videoCountPerLink, setVideoCountPerLink] = useState<number>(1)

  // Multi-Product Extracted List (for top preview selector)
  const [extractedProducts, setExtractedProducts] = useState<ExtractedProduct[]>([])
  const [activeProductIndex, setActiveProductIndex] = useState<number>(0)

  // Modal State for Table Row Image Picker
  const [modalRow, setModalRow] = useState<BatchRow | null>(null)
  const [modalSelectedImage, setModalSelectedImage] = useState<string>("")
  const [modalSelectedImages, setModalSelectedImages] = useState<string[]>([])
  const [zoomPreviewImage, setZoomPreviewImage] = useState<string | null>(null)

  // Modals: Full Specs & Full Video Player
  const [viewSpecsRow, setViewSpecsRow] = useState<BatchRow | null>(null)
  const [previewVideo, setPreviewVideo] = useState<{
    url: string
    title: string
    size?: number
    name?: string
    filename?: string
  } | null>(null)

  // Active Crawled Product Data (Top Preview)
  const [productTitle, setProductTitle] = useState("")
  const [productPrice, setProductPrice] = useState("")
  const [crawledImages, setCrawledImages] = useState<string[]>([])
  const [selectedImage, setSelectedImage] = useState<string>("")
  const [selectedImages, setSelectedImages] = useState<string[]>([])
  const [productDescription, setProductDescription] = useState("")
  const [productAttributes, setProductAttributes] = useState<Array<{ name: string; value: string }>>([])
  const [productSpecsText, setProductSpecsText] = useState("")

  // Model / Character Lock & Multi-KOL Library
  const [kolList, setKolList] = useState<KolItem[]>([])
  const [activeKolId, setActiveKolId] = useState<string>("")
  const [selectedKolIds, setSelectedKolIds] = useState<string[]>([])
  const [modelImage, setModelImage] = useState<string>("")
  const [keepCharacter, setKeepCharacter] = useState(false)
  const [mainKolCount, setMainKolCount] = useState<number>(1)
  const [aiGenderMix, setAiGenderMix] = useState<AiGenderMix>("mixed")
  const [defaultSetting, setDefaultSetting] = useState<string>("")
  const [kolPickerRow, setKolPickerRow] = useState<BatchRow | null>(null)
  const [isBatchKolModalOpen, setIsBatchKolModalOpen] = useState(false)

  // Modal State for Setting / Location Customization
  const [settingPickerRow, setSettingPickerRow] = useState<BatchRow | null>(null)
  const [customSettingInput, setCustomSettingInput] = useState<string>("")
  const [applySettingToAllSelected, setApplySettingToAllSelected] = useState<boolean>(false)
  const [isBatchSettingModalOpen, setIsBatchSettingModalOpen] = useState<boolean>(false)

  // Presets & Video Settings
  const [selectedPreset, setSelectedPreset] = useState("drama_skit")
  const [customPrompt, setCustomPrompt] = useState(REVIEW_PRESETS[0].prompt)
  const [aspectRatio, setAspectRatio] = useState("9:16")
  const [duration, setDuration] = useState("30s")
  const [resolution, setResolution] = useState("1080p")
  const [videoLanguage, setVideoLanguage] = useState<string>("vi")
  const [voiceover, setVoiceover] = useState<boolean>(true)
  const [voiceEngine, setVoiceEngine] = useState<"f5" | "edge" | "none">("none")
  const [voicePreset, setVoicePreset] = useState<string>("nu_reviewer")
  const [bgmGenre, setBgmGenre] = useState<string>("auto")
  const [duckVolume, setDuckVolume] = useState<number>(0.2)
  const [adReady, setAdReady] = useState<boolean>(true)
  const [cameraFocus, setCameraFocus] = useState<"pov" | "balanced" | "kol">("balanced")
  const [povPercent, setPovPercent] = useState<number>(75)
  const [crowdExtras, setCrowdExtras] = useState<number>(-1)
  // Concurrency & Chrome Window Settings
  const [concurrency, setConcurrency] = useState(2)

  // Batch Table Rows (Saved to backend)
  const [batchRows, setBatchRows] = useState<BatchRow[]>([])
  const [rowsLoadState, setRowsLoadState] = useState<"loading" | "ready" | "error">("loading")
  const [rowsLoadError, setRowsLoadError] = useState("")
  const rowsResource = useRef<ReturnType<typeof createRowsResource> | null>(null)
  if (!rowsResource.current) rowsResource.current = createRowsResource(api.getBatchRows)
  const loadVersion = useRef(0)
  const mounted = useRef(true)
  const mediaListRef = useRef(mediaList)
  mediaListRef.current = mediaList
  const pendingSubmitUntilRef = useRef<Record<string, number>>({})
  const pendingSubmitAtSecRef = useRef<Record<string, number>>({})
  const missingTaskStreakRef = useRef<Record<string, number>>({})
  const [searchQuery, setSearchQuery] = useState("")
  const [filterActive, setFilterActive] = useState<"all" | "active">("all")
  const [statusMessage, setStatusMessage] = useState("")

  const rowCharacterLabels = (characters: string[]) =>
    characters.map((url) => kolList.find((k) => k.id && url.includes(k.id))?.name || "")
  const rowReferences = (row: BatchRow) => {
    const pov = (row.povPercent !== undefined ? row.povPercent : povPercent) === 100
    const rowKolCount = row.mainKolCount ?? mainKolCount
    const noFace = pov || rowKolCount === 0
    const characters = rowCharacterImages(row, noFace)
    const characterLabels = rowCharacterLabels(characters)
    const rawProducts = row.selectedImages?.length ? row.selectedImages : row.selectedImage ? [row.selectedImage] : row.images?.length ? [row.images[0]] : []
    const products = capProductImagesForLimit(rawProducts, row.selectedImage, characters.length)
    return { pov, noFace, characters, characterLabels, products }
  }
  const creativeInputForRender = (row: BatchRow, variationSeed?: string): CreativeInput => {
    const refs = rowReferences(row), prior = row.creativePlan, brief = row.creativeBrief
    const effectivePresetId = row.presetId || selectedPreset || "auto"
    const knownPrompt = !row.prompt || REVIEW_PRESETS.some(item => row.prompt === item.prompt || row.prompt === item.legacyPrompt)
    // Older extraction appended a product-description snippet to this field.
    // Keep that source text as data, not as a new user instruction for Muse.
    const customPrompt = row.prompt?.split(/\n\s*(?:Điểm nổi bật|Thông số sản phẩm):/)[0].trim() || ""
    const manual = prior?.source === "edited" ? [prior.hook, prior.demo, prior.mainLine, prior.supportingLine, prior.cta].filter(Boolean).join(" / ") : ""
    const notes = brief?.notes ?? [prior?.notes || (!prior && !knownPrompt ? customPrompt : ""), row.scriptText, manual ? `Gợi ý đã chỉnh tay, Muse có thể phát triển lại để liền mạch: ${manual}` : ""].filter(Boolean).join("\n")
    const effectiveMainKol = refs.pov ? 0 : (refs.noFace ? 0 : (refs.characters.length > 0 ? refs.characters.length : (row.mainKolCount ?? mainKolCount)))
    const effectiveGenderMix = row.aiGenderMix ?? aiGenderMix
    const rawCrowd = row.crowdExtras !== undefined ? row.crowdExtras : crowdExtras
    const isAutoCrowd = rawCrowd < 0
    return { characterMode: refs.noFace ? "generated" : rowCharacterMode(row), mainKolCount: effectiveMainKol, aiGenderMix: effectiveGenderMix, title: row.title, presetId: effectivePresetId,
      duration: row.duration || duration, aspectRatio: row.aspectRatio || aspectRatio, resolution: row.resolution || resolution,
      language: row.language || videoLanguage, referenceCast: refs.characters.length, pov: refs.pov, voiceover: row.voiceover ?? voiceover,
      cameraFocus: row.cameraFocus || cameraFocus, povPercent: row.povPercent !== undefined ? row.povPercent : povPercent,
      productImages: refs.products, characterImages: refs.characters, characterLabels: refs.characterLabels, customSetting: row.customSetting || defaultSetting || "", bgmGenre: row.bgmGenre || bgmGenre || "auto", duckVolume: row.duckVolume !== undefined ? row.duckVolume : duckVolume, adReady: row.adReady !== undefined ? row.adReady : adReady, variationSeed, previousPresetId: brief?.presetId || prior?.presetId, niche: row.niche || "auto",
      description: row.description, attributes: row.attributes,
      density: isAutoCrowd ? "auto" : "custom",
      supportingCast: brief?.supportingCast ?? (effectiveMainKol <= 1 ? 0 : effectiveMainKol - 1), backgroundExtras: isAutoCrowd ? undefined : rawCrowd, productCopies: brief?.productCopies ?? prior?.productCopies,
      notes }
  }

  // Batch Row Selection State
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([])

  const applyStudioConfig = (cfg: any) => {
    if (!cfg || typeof cfg !== "object") return
    if (cfg.characterMode) setKeepCharacter(cfg.characterMode === "reference")
    else if (Array.isArray(cfg.selectedKolIds)) setKeepCharacter(cfg.selectedKolIds.length > 0)
    if (cfg.mainKolCount !== undefined) setMainKolCount(Math.max(0, Math.min(3, Number(cfg.mainKolCount))))
    if (cfg.aiGenderMix && ["auto", "male", "female", "mixed"].includes(cfg.aiGenderMix)) setAiGenderMix(cfg.aiGenderMix)
    if (cfg.defaultSetting !== undefined) setDefaultSetting(String(cfg.defaultSetting || ""))
    if (cfg.selectedKolIds && Array.isArray(cfg.selectedKolIds)) {
      setSelectedKolIds(cfg.selectedKolIds)
      if (cfg.mainKolCount === undefined && cfg.selectedKolIds.length > 0) {
        setMainKolCount(Math.max(1, Math.min(3, cfg.selectedKolIds.length)))
      }
    }
    if (cfg.activeKolId) setActiveKolId(cfg.activeKolId)
    if (cfg.cameraFocus) setCameraFocus(cfg.cameraFocus)
    if (cfg.povPercent !== undefined) setPovPercent(Number(cfg.povPercent))
    if (cfg.crowdExtras !== undefined) setCrowdExtras(Number(cfg.crowdExtras))
    if (cfg.voiceover !== undefined) setVoiceover(Boolean(cfg.voiceover))
    setVoiceEngine("none")
    if (cfg.voicePreset) setVoicePreset(cfg.voicePreset)
    if (cfg.bgmGenre) setBgmGenre(String(cfg.bgmGenre))
    if (cfg.duckVolume !== undefined) setDuckVolume(Number(cfg.duckVolume))
    if (cfg.adReady !== undefined) setAdReady(Boolean(cfg.adReady))
    if (cfg.aspectRatio) setAspectRatio(cfg.aspectRatio)
    if (cfg.duration) setDuration(cfg.duration)
    if (cfg.selectedPreset) {
      setSelectedPreset(cfg.selectedPreset)
      if (cfg.selectedPreset === "auto") {
        setCustomPrompt(AUTO_PRESET_DESC)
      } else {
        const found = REVIEW_PRESETS.find((p) => p.id === cfg.selectedPreset)
        if (found) setCustomPrompt(found.prompt)
      }
    }
    if (cfg.videoLanguage) setVideoLanguage(cfg.videoLanguage)
  }

  const saveRowsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scheduleSaveBatchRows = (rows: BatchRow[]) => {
    if (saveRowsTimerRef.current) clearTimeout(saveRowsTimerRef.current)
    saveRowsTimerRef.current = setTimeout(() => {
      api.saveBatchRows(rows).catch(() => {})
    }, 220)
  }

  const saveStudioConfig = (partial: Record<string, any>) => {
    try {
      const stored = typeof window !== "undefined" ? localStorage.getItem("muse_studio_config") : null
      const current = stored ? JSON.parse(stored) : {}
      const next = { ...current, ...partial }
      if (typeof window !== "undefined") {
        localStorage.setItem("muse_studio_config", JSON.stringify(next))
      }
      api.updateSettings({ studioConfig: next }).catch(() => {})
    } catch (e) {
      console.error("Lỗi lưu cấu hình studio:", e)
    }
  }

  const loadBatchRows = async () => {
    const version = ++loadVersion.current
    setRowsLoadState("loading")
    setRowsLoadError("")
    try {
      const rows = await rowsResource.current!.load()
      if (!mounted.current || version !== loadVersion.current) return
      if (rows.length > 0) {
        const normalized = rows.map((r) => {
          const detected = detectClientNiche(r.title, r.description, r.specs_text)
          const effectiveNiche =
            r.nicheManual && r.niche && r.niche !== "auto"
              ? r.niche
              : detected
          return {
            ...r,
            status: r.status === "needs_review" ? (r.videoUrl ? "done" : "ready") : r.status,
            errorMsg: r.status === "needs_review" ? undefined : r.errorMsg,
            niche: effectiveNiche,
            voiceover: r.voiceover !== undefined ? r.voiceover : true,
            cameraFocus: r.cameraFocus || "pov",
          }
        })
        setBatchRows(normalized)

        // Initialize extractedProducts with loaded rows that have images
        const withImgs = rows.filter((r) => r.images && r.images.length > 0)
        if (withImgs.length > 0) {
          const mapped: ExtractedProduct[] = withImgs.map((r) => ({
            id: r.id,
            url: r.shopeeUrl,
            title: r.title,
            price: r.price,
            images: r.images,
            selectedImage: r.selectedImage || r.images[0] || "",
            selectedImages:
              r.selectedImages && r.selectedImages.length > 0
                ? r.selectedImages
                : [r.selectedImage || r.images[0] || ""],
            description: r.description,
            attributes: r.attributes,
            specs_text: r.specs_text,
          }))
          setExtractedProducts(mapped)
          setActiveProductIndex(0)
          const p = mapped[0]
          setProductTitle(p.title)
          setProductPrice(p.price || "")
          setCrawledImages(p.images)
          setSelectedImage(p.selectedImage)
          setSelectedImages(p.selectedImages || (p.selectedImage ? [p.selectedImage] : []))
          setProductDescription(p.description || "")
          setProductAttributes(p.attributes || [])
          setProductSpecsText(p.specs_text || "")
        }
      } else {
        setBatchRows([])
      }
      setRowsLoadState("ready")
    } catch (error) {
      if (!mounted.current || version !== loadVersion.current) return
      setRowsLoadState("error")
      setRowsLoadError(error instanceof Error ? error.message : String(error))
    }
  }

  // Load batch rows and persistent KOL library from backend on mount
  useEffect(() => {
    mounted.current = true
    // Ensure viewport starts at top

    // Initial restore from localStorage immediately
    try {
      const stored = localStorage.getItem("muse_studio_config")
      if (stored) {
        applyStudioConfig(JSON.parse(stored))
      }
    } catch {}

    // 1. Load KOL Library from Backend Disk Storage (Permanent)
    api
      .getKolLibrary()
      .then((res) => {
        if (res && res.kols && res.kols.length > 0) {
          setKolList(res.kols)
          try {
            const cfg = JSON.parse(localStorage.getItem("muse_studio_config") || "{}")
            const ids = Array.isArray(cfg.selectedKolIds) ? cfg.selectedKolIds.filter((id: string) => res.kols.some(k => k.id === id)) : []
            setSelectedKolIds(ids)
            const primary = res.kols.find(k => k.id === ids[0])
            setActiveKolId(primary?.id || "")
            setModelImage(primary?.image || "")
          } catch {}
        } else {
          // Fallback to localStorage if backend was clean
          try {
            const savedKols = localStorage.getItem("muse_kol_library")
            const savedActiveId = localStorage.getItem("muse_active_kol_id")
            if (savedKols) {
              const parsed = JSON.parse(savedKols) as KolItem[]
              if (Array.isArray(parsed) && parsed.length > 0) {
                setKolList(parsed)
                api.saveKolLibrary(parsed, savedActiveId || "").catch(() => {})
              }
            }
          } catch (e) {
            console.warn("Lỗi tải fallback storage:", e)
          }
        }
      })
      .catch((err) => {
        console.error("Lỗi tải thư viện KOL:", err)
      })

    // 2. Load settings & batch rows
    api
      .getSettings()
      .then((res) => {
        if (res?.settings?.maxConcurrency) {
          setConcurrency(Number(res.settings.maxConcurrency))
        }
        if (res?.settings?.studioConfig) {
          applyStudioConfig(res.settings.studioConfig)
        }
      })
      .catch(() => {})
    void loadBatchRows()
    return () => { mounted.current = false; loadVersion.current++ }
  }, [])

  const isActiveRef = useRef(isActive)
  isActiveRef.current = isActive

  // Real-time Task Progress Sync & Auto-Disappear for Completed Videos
  useEffect(() => {
    let isMounted = true
    let inFlight = false

    const syncTaskProgress = async () => {
      if (inFlight || isActiveRef.current === false) return
      inFlight = true
      try {
        const tasks = await api.getTasks(100)
        if (!isMounted) return

        setBatchRows((prevRows) => {
          let hasChanges = false
          let needsSave = false

          const nextRows: BatchRow[] = []

          const nowMs = Date.now()
          for (let row of prevRows) {
            const pendingUntil = pendingSubmitUntilRef.current[row.id] || 0
            const pendingAtSec = pendingSubmitAtSecRef.current[row.id] || 0
            const isPendingSubmit = pendingUntil > nowMs

            // Find task by taskId or product title in prompt
            const matched = findStudioVideoTask(tasks, row)
            // While a fresh submit is in-flight or just completed without taskId synced yet,
            // ignore any older terminal task matched only by row_id fallback.
            const task =
              matched &&
              isPendingSubmit &&
              !row.taskId &&
              ["failed", "interrupted", "cancelled", "canceled", "completed", "succeeded"].includes(matched.status) &&
              Number(matched.created_at || 0) <= pendingAtSec
                ? undefined
                : matched

            if (!task) {
              // Task not found in active tasks list.
              // If the row was running/rendering/crawling/queued, check if it already finished into mediaList
              if (row.status === "rendering" || row.status === "crawling" || row.status === "queued") {
                if (isPendingSubmit || !row.taskId) {
                  nextRows.push(row)
                  continue
                }
                const matchedMedia = mediaListRef.current.find(
                  (m) =>
                    Boolean(row.taskId && m.task_id === row.taskId)
                )
                if (matchedMedia?.url) {
                  delete missingTaskStreakRef.current[row.id]
                  hasChanges = true
                  needsSave = true
                  nextRows.push({
                    ...row,
                    status: "done",
                    progress: 100,
                    progress_indeterminate: false,
                    progress_text: "✓ Hoàn tất 100%",
                    videoUrl: reconcileCompletedRow(row, row.taskId, matchedMedia.url).videoUrl,
                  })
                  continue
                }
                // Wait for 2 consecutive missing polls after taskId exists before marking error
                if (Array.isArray(tasks)) {
                  const streak = (missingTaskStreakRef.current[row.id] || 0) + 1
                  missingTaskStreakRef.current[row.id] = streak
                  if (streak >= 2) {
                    delete missingTaskStreakRef.current[row.id]
                    hasChanges = true
                    needsSave = true
                    nextRows.push({
                      ...row,
                      status: "error",
                      progress: 0,
                      renderStartedAt: undefined,
                      errorMsg: "Tác vụ đã dừng hoặc phiên Muse.ai đã đóng. Bấm để render lại.",
                    })
                    continue
                  }
                }
              }
              nextRows.push(row)
              continue
            }

            delete missingTaskStreakRef.current[row.id]
            if (isPendingSubmit && ["queued", "running", "recovering"].includes(task.status)) {
              delete pendingSubmitUntilRef.current[row.id]
            }

            if (task.prepared_plan && task.prepared_plan.inputFingerprint !== row.creativePlan?.inputFingerprint) {
              row = { ...row, creativeOriginalSettings: row.creativeOriginalSettings || { presetId: row.presetId, duration: row.duration, voiceover: row.voiceover, crowdExtras: row.crowdExtras }, creativePlan: task.prepared_plan, crowdExtras: task.prepared_plan.backgroundExtras, voiceover: task.prepared_plan.voiceover }
              hasChanges = true; needsSave = true
            }
            if (task.status === "needs_review") {
              const draftUrl = (task as any).draft?.url
              if (draftUrl || row.videoUrl) {
                const completed = reconcileCompletedRow(row, task.id, draftUrl || row.videoUrl)
                hasChanges = true; needsSave = true
                nextRows.push(completed); continue
              }
              if (row.status === "needs_review") {
                hasChanges = true; needsSave = true
                nextRows.push({ ...row, status: "ready", progress: 0, progress_indeterminate: false, errorMsg: undefined })
                continue
              }
            }
            // Task is completed / succeeded
            if (task.status === "completed" || (task.status as string) === "succeeded") {
              const matchedMedia = mediaListRef.current.find((m) => m.task_id === task.id)
              const vUrl =
                (task as any).result?.video?.url ||
                ((task as any).result?.video?.filename
                  ? `/admin/media/${(task as any).result.video.filename}`
                  : undefined) ||
                matchedMedia?.url ||
                row.videoUrl

              const rawDurationMs = Number(task.duration_ms || 0)
              const providerWaitMs = Number(task.metrics?.provider_wait_ms || 0)
              const rawRenderStartedSec = Number(task.render_started_at || 0)
              const rawFinishedSec = Number(task.finished_at || 0)
              const computedDurationSec =
                row.status === "done" && row.renderDurationSec !== undefined
                  ? row.renderDurationSec
                  : rawFinishedSec > 0 && rawRenderStartedSec > 0 && rawFinishedSec >= rawRenderStartedSec
                  ? Math.max(1, rawFinishedSec - rawRenderStartedSec)
                  : rawRenderStartedSec > 0
                  ? Math.max(1, Math.round(Date.now() / 1000 - rawRenderStartedSec))
                  : row.renderStartedAt
                  ? Math.max(1, Math.round((Date.now() - row.renderStartedAt) / 1000))
                  : providerWaitMs > 0
                  ? Math.max(1, Math.round(providerWaitMs / 1000))
                  : rawDurationMs > 0
                  ? Math.max(1, Math.round(rawDurationMs / 1000))
                  : undefined

              const completed = reconcileCompletedRow(row, task.id, vUrl, computedDurationSec)
              if (completed !== row) {
                hasChanges = true
                needsSave = true
                nextRows.push(completed)
                continue
              }

              nextRows.push(row)
              continue
            }

            // Task is running
            if (task.status === "running" || task.status === "recovering") {
              const newProgress = task.progress || 5
              const newText = (task as any).progress_text || ""
              const rawSentSec =
                Number(task.render_started_at || 0) ||
                (task.submission === "sent" ? Number(task.last_submission_at || 0) : 0)
              const startedAtMs = rawSentSec > 0 ? rawSentSec * 1000 : undefined
              if (
                row.status !== "rendering" ||
                row.progress !== newProgress ||
                row.progress_text !== newText ||
                row.progress_indeterminate !== false ||
                row.thread_url !== task.thread_url ||
                row.renderStartedAt !== startedAtMs
              ) {
                hasChanges = true
                if (row.thread_url !== task.thread_url || row.submission !== task.submission) needsSave = true
                nextRows.push({
                  ...row,
                  creativeWorkflow: "muse_direct",
                  taskId: task.id,
                  status: "rendering",
                  progress: newProgress,
                  progress_text: newText,
                  progress_indeterminate: false,
                  renderStartedAt: startedAtMs,
                  renderDurationSec: undefined,
                  thread_url: task.thread_url,
                  submission: task.submission,
                })
                continue
              }
            }

            // Task is queued
            if (task.status === "queued") {
              const newText = task.progress_text || "Đang chờ lượt"
              if (row.status !== "queued" || row.progress !== 0 || row.progress_text !== newText || row.renderStartedAt !== undefined) {
                hasChanges = true
                nextRows.push({
                  ...row,
                  taskId: task.id,
                  status: "queued",
                  progress: 0,
                  progress_text: newText,
                  renderStartedAt: undefined,
                  renderDurationSec: undefined,
                })
                continue
              }
            }

            // Task cancelled -> reset card back to idle so user can run again immediately
            const tStatus = task.status as string
            if (tStatus === "cancelled" || tStatus === "canceled") {
              if (row.status === "rendering" || row.status === "crawling" || row.status === "queued") {
                hasChanges = true
                needsSave = true
                nextRows.push({
                  ...row,
                  taskId: undefined,
                  status: row.videoUrl ? "done" : "idle",
                  progress: row.videoUrl ? 100 : 0,
                  progress_text: undefined,
                  progress_indeterminate: false,
                  renderStartedAt: undefined,
                  errorMsg: undefined,
                })
                continue
              }
            }

            // Task failed, interrupted, or error
            if (
              tStatus === "failed" ||
              tStatus === "interrupted" ||
              tStatus === "error"
            ) {
              const errorMsg = task.error || "Tác vụ đã dừng hoặc hết thời gian chờ."
              if (row.status !== "error" || row.errorMsg !== errorMsg || row.thread_url !== task.thread_url) {
                hasChanges = true
                needsSave = true
                nextRows.push({
                  ...row,
                  taskId: task.id,
                  status: "error",
                  errorMsg,
                  progress_text: task.progress_text,
                  progress_indeterminate: false,
                  renderStartedAt: undefined,
                  thread_url: task.thread_url,
                  submission: task.submission,
                })
                continue
              }
            }

            nextRows.push(row)
          }

          if (needsSave) {
            api.saveBatchRows(nextRows).catch(() => {})
          }

          return hasChanges ? nextRows : prevRows
        })
      } catch (err) {
        // Keep the last known progress during a transient read failure.
      } finally {
        inFlight = false
      }
    }

    const timer = setInterval(syncTaskProgress, 2000)
    syncTaskProgress()

    return () => {
      isMounted = false
      clearInterval(timer)
    }
  }, [])

  const previousActive = useRef(isActive)
  const selectionRef = useRef({ selectedKolIds, activeKolId })
  selectionRef.current = { selectedKolIds, activeKolId }
  useEffect(() => {
    const returning = isActive && !previousActive.current
    previousActive.current = isActive
    if (!isActive) {
      dismissErrorToast(); setRecoveryItems([]); setRecoveryIncluded([])
      setModalRow(null); setZoomPreviewImage(null); setViewSpecsRow(null); setPreviewVideo(null)
      setKolPickerRow(null); setIsBatchKolModalOpen(false)
      setSettingPickerRow(null); setIsBatchSettingModalOpen(false)
    }
    if (!returning) return
    const mainEl = document.querySelector("main")
    if (mainEl) mainEl.scrollTop = 0
    let current = true
    api.getKolLibrary().then(res => {
      if (!current || !mounted.current) return
      const kols = res.kols || []
      setKolList(kols)
      const selected = selectionRef.current.selectedKolIds.filter(id => kols.some(k => k.id === id))
      setSelectedKolIds(selected)
      const primary = kols.find(k => k.id === selectionRef.current.activeKolId && selected.includes(k.id))
        || kols.find(k => selected.includes(k.id))
      setActiveKolId(primary?.id || "")
      setModelImage(primary?.image || "")
    }).catch(() => {})
    api.getSettings().then(res => {
      if (!current || !mounted.current) return
      if (res.settings?.maxConcurrency) setConcurrency(Number(res.settings.maxConcurrency))
    }).catch(() => {})
    return () => { current = false }
  }, [isActive])

  // Handle Preset Change & Sync to checked rows
  const handlePresetChange = (presetId: string) => {
    setSelectedPreset(presetId)
    saveStudioConfig({ selectedPreset: presetId })
    if (presetId === "auto") {
      setCustomPrompt(AUTO_PRESET_DESC)
      if (selectedRowIds.length > 0) {
        const updated = batchRows.map((r) =>
          selectedRowIds.includes(r.id)
            ? {
                ...r,
                presetId: "auto",
                reviewStyle: AUTO_PRESET_NAME,
                prompt: "",
              }
            : r
        )
        setBatchRows(updated)
        api.saveBatchRows(updated).catch(() => {})
        setStatusMessage(`Đã đặt kịch bản ✨ Tự động theo SP cho ${selectedRowIds.length} video đã chọn!`)
      } else {
        setStatusMessage("Đã bật kịch bản mặc định: ✨ Tự động theo sản phẩm.")
      }
      return
    }
    const found = REVIEW_PRESETS.find((p) => p.id === presetId)
    if (found) {
      setCustomPrompt(found.prompt)
      const targetIds = selectedRowIds.length > 0 ? selectedRowIds : []
      if (targetIds.length > 0) {
        const updated = batchRows.map((r) =>
          targetIds.includes(r.id)
            ? {
                ...r,
                presetId: found.id,
                reviewStyle: found.name,
                prompt: found.prompt,
              }
            : r
        )
        setBatchRows(updated)
        api.saveBatchRows(updated).catch(() => {})
        setStatusMessage(`Đã đồng bộ kịch bản "${found.name}" cho ${targetIds.length} video đã chọn!`)
      }
    }
  }

  // Handle Custom Prompt Change & Sync to checked rows
  const handleCustomPromptChange = (newPrompt: string) => {
    setCustomPrompt(newPrompt)
    if (selectedRowIds.length > 0) {
      const updated = batchRows.map((r) =>
        selectedRowIds.includes(r.id) ? { ...r, prompt: newPrompt } : r
      )
      setBatchRows(updated)
      api.saveBatchRows(updated).catch(() => {})
    }
  }

  const buildAndSaveImportedProducts = async (
    items: ImportedShopeeProduct[],
    perProductVideos: number,
    sourceLabel: string
  ) => {
    const newExtracted: ExtractedProduct[] = []
    const newRows: BatchRow[] = []
    const isAutoPreset = selectedPreset === "auto"
    const basePresetIdx = Math.max(0, REVIEW_PRESETS.findIndex((p) => p.id === selectedPreset))
    const selectedKols = kolList.filter((k) => selectedKolIds.includes(k.id))
    const primaryKol = selectedKols[0]
    const charImgs = selectedKols.map((k) => kolImageUrl(k.id))
    const primaryImgModel = charImgs[0] || undefined
    const isNoFace = povPercent === 100 || mainKolCount === 0
    const stamp = Date.now()

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      const baseTitle = item.title || `Sản phẩm Shopee #${i + 1}`
      newExtracted.push({
        id: `batch_${stamp}_${i}_0`,
        url: item.url,
        title: baseTitle,
        price: item.price || "",
        images: item.cleanUrls,
        selectedImage: item.primaryImg,
        selectedImages: item.selectedImgsList,
        description: item.description || "",
        attributes: item.attributes || [],
        specs_text: item.specs_text || "",
      })

      for (let vIdx = 0; vIdx < perProductVideos; vIdx++) {
        const rowId = `batch_${stamp}_${i}_${vIdx}`
        const currentPreset = isAutoPreset
          ? { id: "auto", name: AUTO_PRESET_NAME, prompt: "" }
          : REVIEW_PRESETS[(basePresetIdx + vIdx) % REVIEW_PRESETS.length]

        let initialPrompt = currentPreset.prompt
        if (!isAutoPreset) {
          if (item.specs_text) {
            initialPrompt = `${initialPrompt}\n\nThông số sản phẩm:\n${item.specs_text.split("\n").slice(0, 5).join("\n")}`
          }
          if (item.description) {
            const cleanDesc = item.description.replace(/\s+/g, " ").trim().slice(0, 180)
            initialPrompt = `${initialPrompt}\n\nĐiểm nổi bật: ${cleanDesc}...`
          }
        }

        const rowTitle = perProductVideos > 1 ? `${baseTitle} (Video #${vIdx + 1})` : baseTitle
        const detectedNiche = detectClientNiche(baseTitle, item.description, item.specs_text)
        const assignedAcc = accounts.length > 0 ? accounts[(i + vIdx) % accounts.length] : undefined

        newRows.push({
          id: rowId,
          characterMode: isNoFace ? "generated" : keepCharacter ? "reference" : "generated",
          shopeeUrl: item.url,
          title: rowTitle,
          price: item.price,
          images: item.cleanUrls,
          selectedImage: item.primaryImg,
          selectedImages: item.selectedImgsList,
          modelImage: isNoFace ? undefined : keepCharacter ? primaryImgModel : undefined,
          kolImage: isNoFace ? undefined : keepCharacter ? primaryImgModel : undefined,
          kolImages: isNoFace ? undefined : keepCharacter && charImgs.length > 0 ? charImgs : undefined,
          kolName: isNoFace ? undefined : primaryKol?.name,
          presetId: currentPreset.id,
          prompt: initialPrompt,
          reviewStyle: currentPreset.name,
          aspectRatio,
          duration,
          resolution,
          language: videoLanguage,
          voiceover,
          voiceEngine,
          voicePreset: voicePreset || primaryKol?.voicePreset || "nu_reviewer",
          bgmGenre,
          duckVolume,
          adReady,
          voiceSample: primaryKol?.voiceSample || undefined,
          niche: detectedNiche,
          customSetting: defaultSetting || undefined,
          mainKolCount: isNoFace ? 0 : keepCharacter && charImgs.length > 0 ? charImgs.length : mainKolCount,
          aiGenderMix,
          cameraFocus,
          povPercent,
          crowdExtras,
          affiliateLink: item.affiliateLink,
          commissionRate: item.commissionRate,
          estimatedCommission: item.estimatedCommission,
          salesCount: item.salesCount,
          accountId: assignedAcc?.id,
          accountName: assignedAcc?.name,
          status: "ready",
          enabled: true,
          description: item.description,
          attributes: item.attributes,
          specs_text: item.specs_text,
        })
      }
    }

    if (newRows.length > 0) {
      setExtractedProducts(newExtracted)
      setActiveProductIndex(0)
      const first = newExtracted[0]
      setProductTitle(first.title)
      setProductPrice(first.price || "")
      setCrawledImages(first.images)
      setSelectedImage(first.selectedImage)
      setSelectedImages(first.selectedImages || (first.selectedImage ? [first.selectedImage] : []))
      setProductDescription(first.description || "")
      setProductAttributes(first.attributes || [])
      setProductSpecsText(first.specs_text || "")
      if (first.specs_text) {
        setCustomPrompt(
          `${REVIEW_PRESETS.find((p) => p.id === selectedPreset)?.prompt || ""}\n\nThông số sản phẩm:\n${first.specs_text.split("\n").slice(0, 5).join("\n")}`
        )
      }
      setBatchRows((prev) => {
        const updated = [...newRows, ...prev]
        void api.saveBatchRows(updated)
        return updated
      })
      setStatusMessage(
        `Đã ${sourceLabel} ${newExtracted.length} sản phẩm Shopee và tạo ${newRows.length} thẻ video (${perProductVideos} video/SP)!`
      )
      return true
    }
    return false
  }

  useEffect(() => {
    onRowsChange?.(batchRows)
  }, [batchRows, onRowsChange])

  const lastHandledImportIdRef = useRef<number>(0)
  useEffect(() => {
    if (!importedBatchRequest || importedBatchRequest.id === lastHandledImportIdRef.current) return
    if (rowsLoadState !== "ready") return
    lastHandledImportIdRef.current = importedBatchRequest.id
    void buildAndSaveImportedProducts(
      importedBatchRequest.items,
      importedBatchRequest.videoCount,
      "import từ Affiliate API"
    )
  }, [importedBatchRequest, rowsLoadState])

  // Handle Shopee Extract for multiple links
  const handleExtract = async () => {
    if (rowsLoadState !== "ready") return
    const urls = linksText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0)

    if (urls.length === 0) {
      setStatusMessage("Vui lòng dán ít nhất 1 đường link Shopee")
      return
    }

    setIsExtracting(true)
    const collected: ImportedShopeeProduct[] = []

    for (let i = 0; i < urls.length; i++) {
      const url = urls[i]
      setStatusMessage(`Đang bóc tách link ${i + 1}/${urls.length}: ${url.substring(0, 45)}...`)

      try {
        const res = await api.extractShopee(url)
        if (res.ok) {
          const { cleanUrls, primaryImg, selectedImgsList } = selectSmartShopeeImages(res.images || [])
          collected.push({
            url,
            title: res.title || `Sản phẩm Shopee #${i + 1}`,
            price: res.price || "",
            cleanUrls,
            primaryImg,
            selectedImgsList,
            description: res.description || "",
            attributes: res.attributes || [],
            specs_text: res.specs_text || "",
          })
        }
      } catch (err: any) {
        console.error(`Lỗi link ${url}:`, err)
      }
    }

    const ok = await buildAndSaveImportedProducts(
      collected,
      videoCountPerLink,
      `bóc tách thành công (${collected.length}/${urls.length})`
    )
    if (!ok) {
      setStatusMessage("Không lấy được dữ liệu từ các link đã dán. Vui lòng kiểm tra lại link.")
    }

    setIsExtracting(false)
  }

  // Open Image Picker Modal for a Batch Row
  const handleOpenImagePicker = (row: BatchRow) => {
    setModalRow(row)
    const initialImg = row.selectedImage || (row.images && row.images[0]) || ""
    setModalSelectedImage(initialImg)
    setModalSelectedImages(
      row.selectedImages && row.selectedImages.length > 0
        ? row.selectedImages
        : (initialImg ? [initialImg] : [])
    )
  }

  // Save selection from modal to batchRows
  const handleSaveModalSelection = async () => {
    if (!modalRow) return
    const pov = (modalRow.povPercent !== undefined ? modalRow.povPercent : povPercent) === 100
    const noFace = pov || (modalRow.mainKolCount ?? mainKolCount) === 0
    const kolCount = rowCharacterImages(modalRow, noFace).length
    const chosenPrimary = modalSelectedImage || (modalRow.images && modalRow.images[0]) || ""
    const rawList = modalSelectedImages.length > 0 ? modalSelectedImages : [chosenPrimary]
    const chosenList = capProductImagesForLimit(rawList, chosenPrimary, kolCount)

    const updated = batchRows.map((r) => {
      if (r.id === modalRow.id) {
        return {
          ...r,
          selectedImage: chosenPrimary,
          selectedImages: chosenList,
        }
      }
      return r
    })

    setBatchRows(updated)
    await api.saveBatchRows(updated)

    // Sync to top preview if this is the active product
    if (extractedProducts[activeProductIndex] && extractedProducts[activeProductIndex].id === modalRow.id) {
      setSelectedImage(chosenPrimary)
      setExtractedProducts((prev) =>
        prev.map((p) =>
          p.id === modalRow.id
            ? { ...p, selectedImage: chosenPrimary, selectedImages: chosenList }
            : p
        )
      )
    }

    setModalRow(null)
    setStatusMessage(`Đã cập nhật ảnh render cho: ${modalRow.title.substring(0, 32)}...`)
  }

  // Open Setting / Location Modal for a Batch Row
  const handleOpenSettingDialog = (row: BatchRow) => {
    setSettingPickerRow(row)
    setCustomSettingInput(row.customSetting || "")
    setApplySettingToAllSelected(false)
  }

  // Save Setting / Location
  const isFactorySettingText = (text?: string) =>
    !!text && /(kho|xưởng|nhà máy|warehouse|factory|workshop)/i.test(text)

  const handleSaveSetting = async () => {
    if (!settingPickerRow) return
    const val = customSettingInput.trim() || undefined
    const isFactory = isFactorySettingText(val)
    const targetIds =
      applySettingToAllSelected && selectedRowIds.length > 0 && selectedRowIds.includes(settingPickerRow.id)
        ? selectedRowIds
        : [settingPickerRow.id]

    const updated = batchRows.map((r) =>
      targetIds.includes(r.id)
        ? {
            ...r,
            customSetting: val,
            crowdExtras: isFactory && (r.crowdExtras ?? 0) < 12 ? 12 : r.crowdExtras,
          }
        : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(val ? `Đã lưu bối cảnh: "${val}"!` : "Đã đặt lại bối cảnh về Tự động (Mặc định)!")
    setSettingPickerRow(null)
  }

  // Reset Setting / Location to Auto (Default)
  const handleResetSetting = async () => {
    if (!settingPickerRow) return
    const targetIds =
      applySettingToAllSelected && selectedRowIds.length > 0 && selectedRowIds.includes(settingPickerRow.id)
        ? selectedRowIds
        : [settingPickerRow.id]

    const updated = batchRows.map((r) =>
      targetIds.includes(r.id) ? { ...r, customSetting: undefined } : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage("Đã đặt lại bối cảnh về Tự động (Mặc định)!")
    setSettingPickerRow(null)
  }

  // Open Batch Setting Modal
  const handleOpenBatchSetting = () => {
    if (selectedRowIds.length === 0) {
      setStatusMessage("Vui lòng tích chọn ít nhất 1 video để gán bối cảnh hàng loạt!")
      return
    }
    const firstSelected = batchRows.find((r) => selectedRowIds.includes(r.id))
    setCustomSettingInput(firstSelected?.customSetting || "")
    setIsBatchSettingModalOpen(true)
  }

  // Save Batch Setting for all selected rows
  const handleSaveBatchSetting = async () => {
    if (selectedRowIds.length === 0) return
    const val = customSettingInput.trim() || undefined
    const isFactory = isFactorySettingText(val)
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id)
        ? {
            ...r,
            customSetting: val,
            crowdExtras: isFactory && (r.crowdExtras ?? 0) < 12 ? 12 : r.crowdExtras,
          }
        : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(
      val
        ? `Đã gán bối cảnh cho ${selectedRowIds.length} video!`
        : `Đã đặt bối cảnh về Tự động cho ${selectedRowIds.length} video!`
    )
    setIsBatchSettingModalOpen(false)
  }

  // Select top product preview tab
  const handleSelectProductTab = (idx: number) => {
    if (!extractedProducts[idx]) return
    setActiveProductIndex(idx)
    const p = extractedProducts[idx]
    setProductTitle(p.title)
    setProductPrice(p.price || "")
    setCrawledImages(p.images)
    setSelectedImage(p.selectedImage)
    setSelectedImages(p.selectedImages || (p.selectedImage ? [p.selectedImage] : []))
    setProductDescription(p.description || "")
    setProductAttributes(p.attributes || [])
    setProductSpecsText(p.specs_text || "")
    if (p.specs_text) {
      setCustomPrompt(
        `${REVIEW_PRESETS.find((preset) => preset.id === selectedPreset)?.prompt || ""}\n\nThông số sản phẩm:\n${p.specs_text.split("\n").slice(0, 5).join("\n")}`
      )
    }
  }

  const selectedRecoverableRows = batchRows.filter(row => selectedRowIds.includes(row.id) && canRecoverRow(row))

  const runRecoveryBatch = async (items: RecoveryItem[], selectedCount: number) => {
    if (recoveryLock.current || !items.length) return
    recoveryLock.current = true
    setRecoveryBusy(true)
    setRecoveryError("")
    setRecoveryItems([])
    try {
      const results = await recoverBatch(items, api.recoverTask, result => {
        if (mounted.current) setBatchRows(prev => prev.map(row => row.id === result.rowId ? applyRecoveryResult(row, result) : row))
      })
      if (!mounted.current) return
      const failed = results.filter(r => r.error || (r.task && !["queued", "running", "recovering", "succeeded", "completed"].includes(r.task.status))).length
      setStatusMessage(`Kiểm tra lại: ${results.length - failed} tác vụ đã tiếp nhận, ${failed} lỗi, ${selectedCount - results.length} sản phẩm bỏ qua.`)
    } finally {
      recoveryLock.current = false
      if (mounted.current) setRecoveryBusy(false)
    }
  }

  const [recoverySelectedCount, setRecoverySelectedCount] = useState(0)
  const handleRecoverSelected = () => {
    if (recoveryLock.current) return
    const items = selectedRecoverableRows.map(row => ({ row: { ...row }, thread: row.thread_url || "" }))
    if (!items.length) return
    if (items.some(item => !item.thread.trim())) {
      setRecoveryItems(items)
      setRecoveryIncluded(items.map(item => item.row.id))
      setRecoverySelectedCount(selectedRowIds.length)
      setRecoveryError("")
    } else {
      void runRecoveryBatch(items, selectedRowIds.length)
    }
  }

  const submitRecoveryItems = () => {
    const items = recoveryItems.filter(item => recoveryIncluded.includes(item.row.id))
    if (!items.length || items.some(item => !item.thread.trim())) return
    const invalid = items.some(item => {
      try {
        const url = new URL(item.thread.trim())
        return url.origin !== "https://muse.ai" || !/^\/thread\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.pathname) || Boolean(url.username || url.password)
      } catch { return true }
    })
    if (invalid) { setRecoveryError("URL phải là thread https://muse.ai/thread/... tương ứng với sản phẩm."); return }
    void runRecoveryBatch(items.map(item => ({ ...item, thread: item.thread.trim() })), recoverySelectedCount)
  }

  const handleSelectTopImage = async (img: string) => {
    setSelectedImage(img)
    const newSelected = selectedImages.includes(img)
      ? selectedImages
      : [img, ...selectedImages]
    setSelectedImages(newSelected)
    if (extractedProducts[activeProductIndex]) {
      const activeProd = extractedProducts[activeProductIndex]
      activeProd.selectedImage = img
      activeProd.selectedImages = newSelected
      const updated = batchRows.map((r) =>
        r.id === activeProd.id || (activeProd.url && r.shopeeUrl === activeProd.url)
          ? { ...r, selectedImage: img, selectedImages: newSelected }
          : r
      )
      setBatchRows(updated)
      await api.saveBatchRows(updated)
    }
  }

  const handleInsertSpecs = () => {
    if (!productSpecsText) return
    const addition = `\n\nThông số kỹ thuật sản phẩm:\n${productSpecsText}`
    setCustomPrompt((prev) => `${prev.trim()}${addition}`)
    setStatusMessage("Đã chèn thông số kỹ thuật vào kịch bản review!")
  }

  const handleInsertDesc = () => {
    if (!productDescription) return
    const addition = `\n\nĐiểm nổi bật: ${productDescription.substring(0, 300)}...`
    setCustomPrompt((prev) => `${prev.trim()}${addition}`)
    setStatusMessage("Đã chèn mô tả vào kịch bản review!")
  }

  // Canvas-based image compression to ensure lightweight base64 (~80-150KB) and instant persistence
  const compressImage = (file: File, maxDim = 1024, quality = 0.85): Promise<string> => {
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = (e) => {
        const img = new Image()
        img.onload = () => {
          let width = img.width
          let height = img.height
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width)
              width = maxDim
            } else {
              width = Math.round((width * maxDim) / height)
              height = maxDim
            }
          }
          const canvas = document.createElement("canvas")
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext("2d")
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height)
            resolve(canvas.toDataURL("image/jpeg", quality))
          } else {
            resolve((e.target?.result as string) || "")
          }
        }
        img.onerror = () => resolve((e.target?.result as string) || "")
        img.src = (e.target?.result as string) || ""
      }
      reader.onerror = () => resolve("")
      reader.readAsDataURL(file)
    })
  }

  // Multi-KOL Library Helpers with Backend Disk Persistence
  const saveKolLibrary = (list: KolItem[], newActiveId?: string) => {
    setKolList(list)
    const targetId = newActiveId !== undefined ? newActiveId : activeKolId
    let finalActiveId = ""
    if (targetId && list.some((k) => k.id === targetId)) {
      finalActiveId = targetId
      setActiveKolId(targetId)
      const current = list.find((k) => k.id === targetId)
      if (current) setModelImage(current.image)
    } else {
      setActiveKolId("")
      setModelImage("")
    }

    // 1. Permanent Backend Disk Storage (Application Support)
    api.saveKolLibrary(list, finalActiveId).catch((err) => {
      console.error("Lỗi lưu KOL vào backend:", err)
    })

    // 2. Client localStorage mirror (skip if payload > 1 MB to avoid JS freeze)
    try {
      const json = JSON.stringify(list)
      if (json.length <= 1_000_000) {
        localStorage.setItem("muse_kol_library", json)
      } else {
        localStorage.removeItem("muse_kol_library")
      }
      if (finalActiveId) {
        localStorage.setItem("muse_active_kol_id", finalActiveId)
      } else {
        localStorage.removeItem("muse_active_kol_id")
      }
    } catch (e) {
      // Ignored if client quota exceeded
    }
  }

  // Handle Multi-KOL Upload with Compression
  const handleModelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    const newKols: KolItem[] = []
    const fileArray = Array.from(files)

    for (let idx = 0; idx < fileArray.length; idx++) {
      const file = fileArray[idx]
      const compressedB64 = await compressImage(file, 1024, 0.85)
      if (compressedB64) {
        newKols.push({
          id: `kol_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name.replace(/\.[^/.]+$/, "").slice(0, 20) || `KOL #${kolList.length + newKols.length + 1}`,
          image: compressedB64,
          created_at: Date.now(),
        })
      }
    }

    if (newKols.length > 0) {
      const updatedList = [...newKols, ...kolList]
      const newActive = newKols[0] || updatedList[0]
      saveKolLibrary(updatedList, newActive?.id)
      if (newActive) {
        setModelImage(newActive.image)
        setSelectedKolIds([newActive.id]); setKeepCharacter(true)
        saveStudioConfig({ selectedKolIds: [newActive.id], activeKolId: newActive.id, characterMode: "reference" })

      }
      setStatusMessage(`Đã thêm ${newKols.length} chân dung KOL vào thư viện!`)
    }
  }

  const handleSelectKol = (kol: KolItem) => {
    let nextIds: string[]
    if (selectedKolIds.includes(kol.id)) {
      if (selectedKolIds.length > 1) {
        nextIds = selectedKolIds.filter((id) => id !== kol.id)
      } else {
        nextIds = []
      }
    } else {
      if (selectedKolIds.length >= 3) {
        setStatusMessage("Đã chọn tối đa 3 KOL trong 1 video (Tạo video nhóm 3 người). Bỏ bớt KOL nếu muốn đổi!")
        return
      }
      nextIds = [...selectedKolIds, kol.id]
    }
    setSelectedKolIds(nextIds)
    const primaryId = nextIds[0] || ""
    setActiveKolId(primaryId)
    const selectedKols = kolList.filter((k) => nextIds.includes(k.id))
    const primaryImg = selectedKols[0]?.image || ""
    const compactImgs = selectedKols.map((k) => kolImageUrl(k.id))
    const primaryCompactImg = compactImgs[0] || ""
    setModelImage(primaryImg)
    saveKolLibrary(kolList, primaryId)
    setKeepCharacter(nextIds.length > 0)
    const nextMainCount = nextIds.length > 0 ? nextIds.length : mainKolCount
    setMainKolCount(nextMainCount)
    saveStudioConfig({ selectedKolIds: nextIds, activeKolId: primaryId, mainKolCount: nextMainCount, characterMode: nextIds.length ? "reference" : "generated" })

    if (selectedRowIds.length > 0) {
      const updated = batchRows.map((r) => {
        if (!selectedRowIds.includes(r.id) || ["queued", "rendering", "crawling"].includes(r.status)) return r
        if (selectedKols.length === 0) {
          return { ...(generatedCharacters(r) as BatchRow), mainKolCount: nextMainCount }
        }
        return {
          ...r,
          mainKolCount: nextMainCount,
          characterMode: "reference" as const,
          creativePlan: undefined,
          modelImage: primaryCompactImg,
          kolImage: primaryCompactImg,
          kolName: selectedKols.map((k) => k.name).join(", "),
          kolImages: compactImgs,
          kolNames: selectedKols.map((k) => k.name),
        }
      })
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
    }

    if (nextIds.length === 0) {
      setStatusMessage(`Đã bỏ chọn ảnh mẫu (Dùng ${nextMainCount} KOL AI chính; nhân vật phụ chỉ ở nền)`)
    } else if (nextIds.length === 1) {
      setStatusMessage(`Đã chọn 1 KOL chính: ${selectedKols[0]?.name} (1 người nói & diễn chính; nhân vật phụ ở nền)`)
    } else if (nextIds.length === 2) {
      setStatusMessage(`Đã chọn 2 KOL chính: ${selectedKols[0]?.name} & ${selectedKols[1]?.name} (2 người diễn & đối đáp chính)`)
    } else {
      setStatusMessage(`Đã chọn 3 KOL chính: ${selectedKols.map((k) => k.name).join(", ")} (3 người diễn & tương tác chính)`)
    }
  }

  const handleMainKolCountChange = (count: number) => {
    const clamped = Math.max(0, Math.min(3, count))
    setMainKolCount(clamped)
    if (clamped === 0) {
      saveStudioConfig({ mainKolCount: 0 })
      const targetIds = selectedRowIds
      if (targetIds.length > 0) {
        const updated = batchRows.map((r) => {
          if (!targetIds.includes(r.id) || ["queued", "rendering", "crawling"].includes(r.status)) return r
          return { ...(generatedCharacters(r) as BatchRow), mainKolCount: 0 }
        })
        setBatchRows(updated)
        scheduleSaveBatchRows(updated)
        setStatusMessage(`Đã đặt 0 KOL (sản phẩm là chính, không lộ mặt KOL) cho ${targetIds.length} thẻ đã tích!`)
      } else {
        setStatusMessage("Đã đặt mặc định 0 KOL (sản phẩm là chính, người dẫn thuyết minh cạnh máy quay & đưa tay thao tác).")
      }
      return
    }
    let nextIds = selectedKolIds
    let nextActive = activeKolId
    let nextModelImg = modelImage
    if (keepCharacter && kolList.length > 0) {
      if (selectedKolIds.length > clamped) {
        nextIds = selectedKolIds.slice(0, clamped)
      } else if (selectedKolIds.length < clamped) {
        const pool = [...selectedKolIds]
        for (const k of kolList) {
          if (pool.length >= clamped) break
          if (!pool.includes(k.id)) pool.push(k.id)
        }
        nextIds = pool
      }
      setSelectedKolIds(nextIds)
      nextActive = nextIds[0] || ""
      setActiveKolId(nextActive)
      const chosenKols = kolList.filter((k) => nextIds.includes(k.id))
      nextModelImg = chosenKols[0]?.image || ""
      setModelImage(nextModelImg)
      saveKolLibrary(kolList, nextActive)
    }
    saveStudioConfig({ mainKolCount: clamped, selectedKolIds: nextIds, activeKolId: nextActive })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const chosenKols = kolList.filter((k) => nextIds.includes(k.id))
      const compactImgs = chosenKols.map((k) => kolImageUrl(k.id))
      const primaryCompact = compactImgs[0] || ""
      const updated = batchRows.map((r) => {
        if (!targetIds.includes(r.id) || ["queued", "rendering", "crawling"].includes(r.status)) return r
        if (keepCharacter && chosenKols.length > 0) {
          return {
            ...r,
            mainKolCount: clamped,
            characterMode: "reference" as const,
            creativePlan: undefined,
            modelImage: primaryCompact,
            kolImage: primaryCompact,
            kolName: chosenKols.map((k) => k.name).join(", "),
            kolImages: compactImgs,
            kolNames: chosenKols.map((k) => k.name),
          }
        }
        return { ...r, mainKolCount: clamped, creativePlan: undefined }
      })
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(`Đã cập nhật ${clamped} KOL chính cho ${targetIds.length} thẻ đã tích!`)
    } else {
      setStatusMessage(`Đã đặt mặc định ${clamped} KOL chính cho link mới (chọn thẻ nếu muốn đổi thẻ có sẵn).`)
    }
  }

  const handleAiGenderMixChange = (mix: AiGenderMix) => {
    setAiGenderMix(mix)
    saveStudioConfig({ aiGenderMix: mix })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) && !["queued", "rendering", "crawling"].includes(r.status)
          ? { ...r, aiGenderMix: mix, creativePlan: undefined }
          : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(`Đã cập nhật giới tính AI cho ${targetIds.length} thẻ đã tích!`)
    } else {
      setStatusMessage("Đã lưu giới tính KOL AI mặc định cho link mới.")
    }
  }

  const FACTORY_SETTING_VALUE = "Kho sản xuất, nhà máy công nghiệp có nhiều công nhân làm việc và nhiều sản phẩm cùng mẫu đang review"

  const handleDefaultSettingPreset = (val: string) => {
    setDefaultSetting(val)
    const isFactory = val.toLowerCase().includes("kho sản xuất") || val.toLowerCase().includes("nhà máy")
    if (isFactory && crowdExtras < 10) {
      setCrowdExtras(12)
      saveStudioConfig({ defaultSetting: val, crowdExtras: 12 })
    } else {
      saveStudioConfig({ defaultSetting: val })
    }
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) && !["queued", "rendering", "crawling"].includes(r.status)
          ? {
              ...r,
              customSetting: val || undefined,
              crowdExtras: isFactory && (r.crowdExtras ?? 0) < 10 ? 12 : r.crowdExtras,
            }
          : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(
        isFactory
          ? `Đã áp dụng bối cảnh 🏭 Kho sản xuất cho ${targetIds.length} thẻ đã tích!`
          : val
          ? `Đã đặt bối cảnh cho ${targetIds.length} thẻ đã tích!`
          : `Đã đặt bối cảnh Tự động cho ${targetIds.length} thẻ đã tích!`
      )
    } else {
      setStatusMessage(
        isFactory
          ? "Đã lưu bối cảnh mặc định: 🏭 Kho sản xuất (chọn thẻ nếu muốn đổi thẻ có sẵn)."
          : "Đã đặt bối cảnh mặc định về Tự động theo sản phẩm."
      )
    }
  }

  const handleDeleteKol = (kolId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const updated = kolList.filter((k) => k.id !== kolId)
    const nextActive = activeKolId === kolId ? (updated[0]?.id || "") : activeKolId
    saveKolLibrary(updated, nextActive)
    setStatusMessage("Đã xoá KOL khỏi thư viện")
  }

  // Stop running or queued task for a specific row
  const handleStopRowTask = async (row: BatchRow) => {
    let targetTaskId = row.taskId
    if (!targetTaskId) {
      try {
        const tasks = await api.getTasks(100)
        const matched = tasks.find(
          (t) =>
            (t as any).row_id === row.id &&
            ["queued", "running", "recovering"].includes(t.status as string)
        )
        targetTaskId = matched?.id
      } catch {}
    }
    if (targetTaskId) {
      try {
        await api.cancelTask(targetTaskId)
      } catch (err) {
        console.error("Lỗi dừng tác vụ:", err)
      }
    }
    const updated = batchRows.map((r) =>
      r.id === row.id
        ? {
            ...r,
            taskId: undefined,
            status: r.videoUrl ? ("done" as const) : ("idle" as const),
            progress: r.videoUrl ? 100 : 0,
            progress_text: undefined,
            progress_indeterminate: false,
            renderStartedAt: undefined,
            errorMsg: undefined,
          }
        : r
    )
    setBatchRows(updated)
    scheduleSaveBatchRows(updated)
    setStatusMessage(`Đã dừng tác vụ: ${row.title}`)
  }

  // Delete Row
  const handleDeleteRow = async (id: string) => {
    const updated = batchRows.filter((r) => r.id !== id)
    setBatchRows(updated)
    await api.saveBatchRows(updated)
  }

  // Sync bottom toolbar changes ONLY to checked batch rows (or save default when none checked)
  const handleRatioClick = (ratio: string) => {
    setAspectRatio(ratio)
    saveStudioConfig({ aspectRatio: ratio })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, aspectRatio: ratio } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(`Đã đổi khung hình ${ratio} cho ${targetIds.length} thẻ đã tích!`)
    }
  }

  const handleDurationClick = (dur: string) => {
    setDuration(dur)
    saveStudioConfig({ duration: dur })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, duration: dur } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(`Đã đổi thời gian ~${dur} cho ${targetIds.length} thẻ đã tích!`)
    }
  }

  const handleResolutionClick = (res: string) => {
    setResolution(res)
    saveStudioConfig({ resolution: res })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, resolution: res } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(`Đã đổi độ phân giải ${res} cho ${targetIds.length} thẻ đã tích!`)
    }
  }

  const handleLanguageChange = (lang: string) => {
    setVideoLanguage(lang)
    saveStudioConfig({ videoLanguage: lang })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, language: lang } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      const langObj = LANGUAGE_OPTIONS.find((l) => l.id === lang)
      setStatusMessage(`Đã đặt ngôn ngữ ${langObj ? `${langObj.flag} ${langObj.name}` : lang} cho ${targetIds.length} thẻ đã tích!`)
    }
  }

  const handleVoiceoverClick = (enabled: boolean) => {
    setVoiceover(enabled)
    saveStudioConfig({ voiceover: enabled })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, voiceover: enabled } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(
        enabled
          ? `Đã bật lời thoại cho ${targetIds.length} thẻ đã tích!`
          : `Đã tắt lời thoại (chỉ nhạc nền & âm thanh) cho ${targetIds.length} thẻ đã tích!`
      )
    }
  }

  const handleVoiceEngineChange = (engine: "f5" | "edge" | "none") => {
    setVoiceEngine(engine)
    saveStudioConfig({ voiceEngine: engine })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, voiceEngine: engine } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
    }
  }

  const handleVoicePresetChange = (presetId: string) => {
    setVoicePreset(presetId)
    saveStudioConfig({ voicePreset: presetId })
    const preset = VOICE_PRESETS.find((p) => p.id === presetId)
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, voicePreset: presetId } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      if (preset) {
        setStatusMessage(`Đã chọn mẫu giọng "${preset.name}" cho ${targetIds.length} thẻ đã tích!`)
      }
    }
  }

  const handleBgmGenreChange = (genre: string) => {
    setBgmGenre(genre)
    saveStudioConfig({ bgmGenre: genre })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, bgmGenre: genre } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      const opt = BGM_GENRE_OPTIONS.find((g) => g.id === genre)
      setStatusMessage(`Đã đặt nhạc nền "${opt?.label || genre}" cho ${targetIds.length} thẻ đã tích!`)
    }
  }

  const handleDuckVolumeChange = (vol: number) => {
    setDuckVolume(vol)
    saveStudioConfig({ duckVolume: vol })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, duckVolume: vol } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
    }
  }

  const handleAdReadyChange = (enabled: boolean) => {
    setAdReady(enabled)
    saveStudioConfig({ adReady: enabled })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, adReady: enabled } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(
        enabled
          ? `Đã bật Chuẩn Meta Ads (Partnership Ready) cho ${targetIds.length} thẻ đã tích!`
          : `Đã tắt Chuẩn Meta Ads cho ${targetIds.length} thẻ đã tích.`
      )
    } else {
      setStatusMessage(
        enabled
          ? "Đã bật mặc định 🛡️ Chuẩn Meta Ads cho video mới (nhạc AI không lời + hậu kỳ MP4)."
          : "Đã tắt mặc định Chuẩn Meta Ads cho video mới."
      )
    }
  }

  const handleCrowdExtrasChange = (num: number) => {
    setCrowdExtras(num)
    saveStudioConfig({ crowdExtras: num })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, crowdExtras: num } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(
        num < 0
          ? `Đã đặt diễn viên phụ Tự động theo kịch bản cho ${targetIds.length} thẻ đã tích!`
          : num === 0
          ? `Đã tắt diễn viên phụ cho ${targetIds.length} thẻ đã tích!`
          : `Đã đặt ${num} diễn viên phụ cho ${targetIds.length} thẻ đã tích!`
      )
    } else {
      setStatusMessage(
        num < 0
          ? "Đã bật Tự động diễn viên phụ theo kịch bản cho link mới."
          : num === 0
          ? "Đã tắt mặc định diễn viên phụ cho link mới."
          : `Đã lưu mặc định ${num} diễn viên phụ cho link mới.`
      )
    }
  }

  const applyVideoMode = (mode: "balanced" | "kol" | "pov") => {
    const nextFocus: "balanced" | "kol" | "pov" = mode
    const nextPercent = mode === "pov" ? 100 : mode === "balanced" ? 75 : 20
    const modeLabel =
      mode === "pov"
        ? "🎥 POV (Góc thứ 1)"
        : mode === "balanced"
        ? "⚖️ Tập trung SP (Làm + Nói)"
        : "🎬 Góc toàn / KOL"
    return { nextFocus, nextPercent, modeLabel }
  }

  const handleVideoModeChange = (mode: "balanced" | "kol" | "pov") => {
    const { nextFocus, nextPercent, modeLabel } = applyVideoMode(mode)
    setPovPercent(nextPercent)
    setCameraFocus(nextFocus)
    saveStudioConfig({ cameraFocus: nextFocus, povPercent: nextPercent })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, povPercent: nextPercent, cameraFocus: nextFocus } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(`Đã chuyển sang ${modeLabel} cho ${targetIds.length} thẻ đã tích!`)
    }
  }

  const handleBatchChangeVideoMode = async (mode: "balanced" | "kol" | "pov") => {
    if (selectedRowIds.length === 0) return
    const { nextFocus, nextPercent, modeLabel } = applyVideoMode(mode)
    saveStudioConfig({ cameraFocus: nextFocus, povPercent: nextPercent })
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id) ? { ...r, cameraFocus: nextFocus, povPercent: nextPercent } : r
    )
    setBatchRows(updated)
    scheduleSaveBatchRows(updated)
    setStatusMessage(`Đã chuyển sang ${modeLabel} cho ${selectedRowIds.length} video đã chọn!`)
  }

  const handlePovPercentChange = (val: number) => {
    setPovPercent(val)
    const focus: "pov" | "balanced" | "kol" = val >= 70 ? "pov" : val >= 40 ? "balanced" : "kol"
    setCameraFocus(focus)
    saveStudioConfig({ povPercent: val, cameraFocus: focus })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, povPercent: val, cameraFocus: focus } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
    }
  }

  const handleCameraFocusClick = (focus: "pov" | "balanced" | "kol") => {
    setCameraFocus(focus)
    const newPercent = focus === "pov" ? 85 : focus === "balanced" ? 50 : 20
    setPovPercent(newPercent)
    saveStudioConfig({ cameraFocus: focus, povPercent: newPercent })
    const targetIds = selectedRowIds
    if (targetIds.length > 0) {
      const updated = batchRows.map((r) =>
        targetIds.includes(r.id) ? { ...r, cameraFocus: focus, povPercent: newPercent } : r
      )
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
    }
  }

  const handleBatchChangeNiche = async (nicheId: string) => {
    if (selectedRowIds.length === 0) return
    const nicheObj = NICHE_OPTIONS.find((n) => n.id === nicheId)
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id) ? { ...r, niche: nicheId, nicheManual: true } : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(`Đã đổi ngách "${nicheObj?.label || nicheId}" cho ${selectedRowIds.length} video đã chọn!`)
  }

  const handleRowNicheChange = async (rowId: string, nicheId: string) => {
    const nicheObj = NICHE_OPTIONS.find((n) => n.id === nicheId)
    const updated = batchRows.map((r) =>
      r.id === rowId ? { ...r, niche: nicheId, nicheManual: true } : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(`Đã đổi ngách thẻ sang "${nicheObj?.label || nicheId}".`)
  }

  const handleBatchChangeVoiceover = async (enabledStr: string) => {
    if (selectedRowIds.length === 0) return
    const enabled = enabledStr === "true"
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id) ? { ...r, voiceover: enabled } : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(
      enabled
        ? `Đã bật lời thoại cho ${selectedRowIds.length} video đã chọn!`
        : `Đã tắt lời thoại cho ${selectedRowIds.length} video đã chọn (Chế độ review âm thanh chân thực + BGM)!`
    )
  }

  const handleBatchChangeCameraFocus = async (focusVal: string) => {
    if (selectedRowIds.length === 0) return
    const focus = focusVal as "pov" | "balanced" | "kol"
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id) ? { ...r, cameraFocus: focus } : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(
      focus === "pov"
        ? `Đã chuyển sang góc quay POV cận cảnh SP (85%) cho ${selectedRowIds.length} video đã chọn!`
        : `Đã chuyển sang góc quay cân bằng KOL cho ${selectedRowIds.length} video đã chọn!`
    )
  }

  // Handle Row Review Preset Change
  const handleRowPresetChange = async (rowId: string, presetVal: string) => {
    if (presetVal === "auto") {
      const updated = batchRows.map((r) =>
        r.id === rowId ? { ...r, presetId: "auto", reviewStyle: AUTO_PRESET_NAME, prompt: "" } : r
      )
      setBatchRows(updated)
      await api.saveBatchRows(updated)
      return
    }
    const preset =
      REVIEW_PRESETS.find((p) => p.id === presetVal || p.name === presetVal) ||
      REVIEW_PRESETS[0]
    const updated = batchRows.map((r) =>
      r.id === rowId ? { ...r, presetId: preset.id, reviewStyle: preset.name, prompt: preset.prompt } : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
  }

  // Random Review Script across selected rows
  const handleBatchRandomPresets = async () => {
    if (selectedRowIds.length === 0) return
    const shuffled = [...REVIEW_PRESETS].sort(() => Math.random() - 0.5)
    let idx = 0
    const updated = batchRows.map((r) => {
      if (selectedRowIds.includes(r.id)) {
        const randomPreset = shuffled[idx % shuffled.length]
        idx++
        return {
          ...r,
          presetId: randomPreset.id,
          reviewStyle: randomPreset.name,
          prompt: randomPreset.prompt,
        }
      }
      return r
    })
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(`Đã xoay vòng ngẫu nhiên kịch bản cho ${selectedRowIds.length} video đã chọn!`)
  }

  // Handle Batch Review Preset Change
  const handleBatchPresetChange = async (presetVal: string) => {
    if (selectedRowIds.length === 0) return
    if (presetVal === "random") {
      return handleBatchRandomPresets()
    }
    const preset =
      REVIEW_PRESETS.find((p) => p.id === presetVal || p.name === presetVal) ||
      REVIEW_PRESETS[0]
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id) && !["queued","rendering","crawling"].includes(r.status)
        ? { ...r, presetId: preset.id, reviewStyle: preset.name, prompt: preset.prompt }
        : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(`Đã đổi kịch bản "${preset.name}" cho ${selectedRowIds.length} video đã chọn!`)
  }

  // Adjust / set video count per product with rotating review styles
  const handleBatchSetVideoCount = async (targetCount: number) => {
    if (selectedRowIds.length === 0) return
    const selectedRows = batchRows.filter((r) => selectedRowIds.includes(r.id))
    if (selectedRows.length === 0) return

    // Group selected rows by base product identity
    const getBaseKey = (r: BatchRow) =>
      r.shopeeUrl || r.title.replace(/\s*\(Video\s*#\d+\)$/, "").trim()

    const uniqueBaseProducts = new Map<string, BatchRow>()
    for (const r of selectedRows) {
      const key = getBaseKey(r)
      if (!uniqueBaseProducts.has(key)) {
        uniqueBaseProducts.set(key, r)
      }
    }

    let nextBatchRows = [...batchRows]
    const newlySelectedIds = new Set<string>()

    uniqueBaseProducts.forEach((baseRow, key) => {
      const baseTitle = baseRow.title.replace(/\s*\(Video\s*#\d+\)$/, "").trim()
      const existingCopies = nextBatchRows.filter((r) => getBaseKey(r) === key)

      const basePresetIdx = Math.max(
        0,
        REVIEW_PRESETS.findIndex(
          (p) => p.name === baseRow.reviewStyle || p.id === baseRow.reviewStyle
        )
      )

      if (targetCount === 1) {
        const firstCopy = existingCopies[0] || baseRow
        const cleanFirst: BatchRow = {
          ...firstCopy,
          title: baseTitle,
        }
        const otherCopyIds = existingCopies.slice(1).map((c) => c.id)
        nextBatchRows = nextBatchRows
          .filter((r) => !otherCopyIds.includes(r.id))
          .map((r) => (r.id === cleanFirst.id ? cleanFirst : r))
        newlySelectedIds.add(cleanFirst.id)
      } else {
        const currentCount = existingCopies.length
        let productCopies = [...existingCopies]

        if (currentCount < targetCount) {
          for (let v = currentCount; v < targetCount; v++) {
            const nextPreset = REVIEW_PRESETS[(basePresetIdx + v) % REVIEW_PRESETS.length]
            const newCopy: BatchRow = {
              ...baseRow,
              creativePlan: undefined,
              creativeOriginalSettings: undefined,
              id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${v}`,
              title: `${baseTitle} (Video #${v + 1})`,
              presetId: nextPreset.id,
              reviewStyle: nextPreset.name,
              prompt: nextPreset.prompt,
              status: "ready",
              taskId: undefined,
              progress: undefined,
              progress_text: undefined,
            }
            productCopies.push(newCopy)
            nextBatchRows.unshift(newCopy)
          }
        } else if (currentCount > targetCount) {
          const excess = productCopies.slice(targetCount)
          const excessIds = excess.map((e) => e.id)
          nextBatchRows = nextBatchRows.filter((r) => !excessIds.includes(r.id))
          productCopies = productCopies.slice(0, targetCount)
        }

        for (let idx = 0; idx < productCopies.length; idx++) {
          const rowCopy = productCopies[idx]
          const assignedPreset = REVIEW_PRESETS[(basePresetIdx + idx) % REVIEW_PRESETS.length]
          const updatedCopy: BatchRow = {
            ...rowCopy,
            creativePlan: undefined,
            title: `${baseTitle} (Video #${idx + 1})`,
            presetId: assignedPreset.id,
            reviewStyle: assignedPreset.name,
            prompt: assignedPreset.prompt,
          }
          nextBatchRows = nextBatchRows.map((r) => (r.id === updatedCopy.id ? updatedCopy : r))
          newlySelectedIds.add(updatedCopy.id)
        }
      }
    })

    setBatchRows(nextBatchRows)
    setSelectedRowIds(Array.from(newlySelectedIds))
    await api.saveBatchRows(nextBatchRows)
    setStatusMessage(
      `Đã đặt ${targetCount} video cho mỗi sản phẩm (${uniqueBaseProducts.size} sản phẩm, tổng ${newlySelectedIds.size} video)!`
    )
  }

  // Handle clicking on 1, 2, 3, 5 video count buttons
  const handleVideoCountClick = async (cnt: number) => {
    setVideoCountPerLink(cnt)
    if (selectedRowIds.length > 0) {
      await handleBatchSetVideoCount(cnt)
    }
  }

  // Batch Assign specific KOL
  const handleBatchAssignSpecificKol = async (kol: KolItem) => {
    if (selectedRowIds.length === 0) return
    const imgUrl = kolImageUrl(kol.id)
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id) && !["queued","rendering","crawling"].includes(r.status)
        ? {
            ...r,
            characterMode: "reference" as const, creativePlan: undefined,
            modelImage: imgUrl,
            kolImage: imgUrl,
            kolName: kol.name,
            kolImages: [imgUrl],
            kolNames: [kol.name],
          }
        : r
    )
    setBatchRows(updated)
    scheduleSaveBatchRows(updated)
    setIsBatchKolModalOpen(false)
    setStatusMessage(`Đã gán KOL "${kol.name}" cho ${selectedRowIds.length} video đã chọn!`)
  }

  // Batch Random KOL with round-robin assignment
  const handleBatchRandomKol = async () => {
    if (kolList.length === 0 || selectedRowIds.length === 0) return
    const shuffled = [...kolList].sort(() => Math.random() - 0.5)
    let kIdx = 0
    const updated = batchRows.map((r) => {
      if (selectedRowIds.includes(r.id) && !["queued","rendering","crawling"].includes(r.status)) {
        const chosenKol = shuffled[kIdx % shuffled.length]
        kIdx++
        const imgUrl = kolImageUrl(chosenKol.id)
        return {
          ...r,
          characterMode: "reference" as const, creativePlan: undefined,
          modelImage: imgUrl,
          kolImage: imgUrl,
          kolName: chosenKol.name,
          kolImages: [imgUrl],
          kolNames: [chosenKol.name],
        }
      }
      return r
    })
    setBatchRows(updated)
    scheduleSaveBatchRows(updated)
    setIsBatchKolModalOpen(false)
    setStatusMessage(`Đã random xoay vòng KOL cho ${selectedRowIds.length} video đã chọn!`)
  }

  // Batch Clear KOL
  const handleBatchClearKol = async () => {
    if (selectedRowIds.length === 0) return
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id) && !["queued","rendering","crawling"].includes(r.status)
        ? generatedCharacters(r) as BatchRow
        : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setIsBatchKolModalOpen(false)
    setStatusMessage(`Đã huỷ gán KOL cho ${selectedRowIds.length} video đã chọn!`)
  }

  const videoRequest = (row: BatchRow) => {
    const { pov: is100Pov, characters: charImgs, characterLabels: charLabels, products: prodImgs } = rowReferences(row)
    const primaryChar = charImgs[0]
    const matchingKol = kolList.find(k => selectedKolIds.includes(k.id)) || kolList[0]
    const workflow = "muse_direct" as const
    const effectiveMainKol = is100Pov ? 0 : (charImgs.length > 0 ? charImgs.length : (row.mainKolCount ?? mainKolCount))
    const effectiveGenderMix = row.aiGenderMix ?? aiGenderMix
    const rawCrowd = row.crowdExtras !== undefined ? row.crowdExtras : crowdExtras
    const variationSeed = `v_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    return {
        rowId: row.id,
        characterMode: rowCharacterMode(row),
        mainKolCount: effectiveMainKol,
        aiGenderMix: effectiveGenderMix,
        mode: "video" as const,
        creativeWorkflow: workflow,
        creativeInput: creativeInputForRender(row, variationSeed),
        variationSeed,
        previousPresetId: row.creativeBrief?.presetId || row.creativePlan?.presetId,
        attributes: row.attributes, description: row.description,
        prompt: row.title,
        presetId: row.presetId,
        creativePlan: undefined,
        title: row.title,
        productTitle: row.title,
        aspectRatio: row.aspectRatio || aspectRatio,
        duration: row.duration || duration,
        resolution: row.resolution || resolution,
        language: row.language || videoLanguage,
        voiceover: row.voiceover !== undefined ? row.voiceover : voiceover,
        voiceEngine: "none" as const,
        voicePreset: row.voicePreset || (rowCharacterMode(row) === "reference" ? matchingKol?.voicePreset : undefined) || voicePreset,
        duckVolume: row.duckVolume !== undefined ? row.duckVolume : duckVolume,
        voiceSample: undefined,
        scriptText: undefined,
        niche: row.niche || "auto",
        cameraFocus: is100Pov ? "pov" : (row.cameraFocus || cameraFocus),
        povPercent: row.povPercent !== undefined ? row.povPercent : povPercent,
        crowdExtras: rawCrowd < 0 ? undefined : rawCrowd,
        customSetting: row.customSetting || defaultSetting || undefined,
        bgmGenre: row.bgmGenre || bgmGenre || "auto",
        adReady: row.adReady !== undefined ? row.adReady : adReady,
        characterImage: primaryChar || undefined,
        characterImages: charImgs.length > 0 ? charImgs : undefined,
        characterLabels: charLabels.some(Boolean) ? charLabels : undefined,
        productImages: prodImgs,
        async: true,
        accountId: row.accountId && row.accountId !== "auto" ? row.accountId : undefined,
      }
  }

  // Render single video row on-demand
  const handleRenderSingleRow = async (row: BatchRow) => {
    if (row.status === "rendering" || row.status === "queued" || row.status === "crawling") {
      setStatusMessage("Video này đang được render hoặc đã nằm trong hàng chờ!")
      return
    }

    const nowSec = Math.floor(Date.now() / 1000) - 2
    pendingSubmitUntilRef.current[row.id] = Date.now() + 10000
    pendingSubmitAtSecRef.current[row.id] = nowSec
    delete missingTaskStreakRef.current[row.id]
    setStatusMessage(`Đang đưa "${row.title}" vào hàng chờ tạo AI...`)

    setBatchRows((prev) =>
      prev.map((r) =>
        r.id === row.id
          ? {
              ...r,
              taskId: undefined,
              status: "queued",
              progress: 0,
              progress_indeterminate: false,
              progress_text: "Đang chờ lượt",
              errorMsg: undefined,
              thread_url: undefined,
              submission: undefined,
              renderStartedAt: undefined,
              renderDurationSec: undefined,
            }
          : r
      )
    )

    try {
      const resp = await api.submitGenerate(videoRequest(row))

      const tid = (resp as any)?.taskId || (resp as any)?.jobId
      const respSentSec = Number((resp as any)?.render_started_at || 0)
      const isRespRunning = (resp as any)?.status === "running"
      pendingSubmitUntilRef.current[row.id] = Date.now() + 2500
      setBatchRows((prev) =>
        prev.map((r) =>
          r.id === row.id
            ? {
                ...r,
                taskId: tid,
                creativeWorkflow: "muse_direct",
                status: isRespRunning ? "rendering" : "queued",
                progress: isRespRunning ? Number((resp as any)?.progress || 5) : 0,
                progress_indeterminate: false,
                progress_text: (resp as any)?.progress_text || (isRespRunning ? "5%" : "Đang chờ lượt"),
                errorMsg: undefined,
                renderStartedAt: respSentSec > 0 ? respSentSec * 1000 : undefined,
              }
            : r
        )
      )
      setStatusMessage(`Đã gửi tạo video thành công cho "${row.title}"!`)
    } catch (err: any) {
      delete pendingSubmitUntilRef.current[row.id]
      setBatchRows((prev) =>
        prev.map((r) =>
          r.id === row.id
            ? { ...r, status: "error", errorMsg: err.message || "Lỗi gửi lệnh", renderStartedAt: undefined }
            : r
        )
      )
      setStatusMessage(`Lỗi tạo video: ${err.message || err}`)
    }
  }

  // Start Batch Generation
  const handleStartBatch = async () => {
    if (rowsLoadState !== "ready") return
    // If user checked specific rows, render ONLY the selected rows!
    // Otherwise fallback to all enabled rows.
    const targetRows = selectedRowIds.length > 0
      ? batchRows.filter((r) => selectedRowIds.includes(r.id))
      : batchRows

    if (targetRows.length === 0) {
      setStatusMessage("Vui lòng thêm hoặc tích chọn ít nhất 1 video để tạo AI")
      return
    }

    // Filter out rows that are already rendering or queued to prevent duplicate submissions
    const eligibleRows = targetRows.filter(
      (r) => r.status !== "rendering" && r.status !== "queued" && r.status !== "crawling"
    )

    if (eligibleRows.length === 0) {
      setStatusMessage("Các video đã chọn đang được render hoặc đã nằm trong hàng chờ!")
      return
    }

    const eligibleIds = eligibleRows.map((r) => r.id)
    const nowSec = Math.floor(Date.now() / 1000) - 2
    for (const id of eligibleIds) {
      pendingSubmitUntilRef.current[id] = Date.now() + 15000
      pendingSubmitAtSecRef.current[id] = nowSec
      delete missingTaskStreakRef.current[id]
    }
    setStatusMessage(`Đã đưa ${eligibleRows.length} video vào hàng chờ tạo AI...`)

    // Mark eligible rows as queued without starting elapsed timer until sent to Muse
    setBatchRows((prev) =>
      prev.map((r) =>
        eligibleIds.includes(r.id)
          ? {
              ...r,
              taskId: undefined,
              status: "queued",
              progress: 0,
              progress_indeterminate: false,
              progress_text: "Đang chờ lượt",
              errorMsg: undefined,
              thread_url: undefined,
              submission: undefined,
              renderStartedAt: undefined,
              renderDurationSec: undefined,
            }
          : r
      )
    )

    // Clear selection for submitted rows so user can pick other products immediately!
    setSelectedRowIds((prev) => prev.filter((id) => !eligibleIds.includes(id)))

    const aiRows = eligibleRows
    for (let offset = 0; offset < aiRows.length; offset += 5) {
      const chunk = aiRows.slice(offset, offset + 5)
      try {
        const response = await api.generateCreativeBatch(chunk.map(videoRequest))
        for (const item of response.results) {
          if (item.error) delete pendingSubmitUntilRef.current[item.rowId]
          else pendingSubmitUntilRef.current[item.rowId] = Date.now() + 2500
        }
        setBatchRows(previous => previous.map(row => {
          const item = response.results.find(item => item.rowId === row.id)
          if (!item) return row
          if (item.error) return { ...row, status: "error", errorMsg: item.error, renderStartedAt: undefined }
          const tSentSec = Number(item.task?.render_started_at || 0)
          const tRunning = item.task?.status === "running"
          return {
            ...row,
            taskId: item.task!.id,
            creativeWorkflow: "muse_direct",
            status: tRunning ? "rendering" : "queued",
            progress: tRunning ? Number(item.task?.progress || 5) : 0,
            progress_indeterminate: false,
            progress_text: item.task?.progress_text || (tRunning ? "5%" : "Đang chờ lượt"),
            errorMsg: undefined,
            renderStartedAt: tSentSec > 0 ? tSentSec * 1000 : undefined,
          }
        }))
      } catch (error: any) {
        for (const item of chunk) delete pendingSubmitUntilRef.current[item.id]
        setBatchRows(previous => previous.map(row => chunk.some(item => item.id === row.id) ? { ...row, status: "error", errorMsg: error.message || String(error), renderStartedAt: undefined } : row))
      }
    }

    onStartRender()
  }

  // Selection Helpers
  const isAllRowsSelected =
    batchRows.length > 0 && selectedRowIds.length === batchRows.length

  const handleToggleSelectAllRows = () => {
    if (isAllRowsSelected) {
      setSelectedRowIds([])
    } else {
      setSelectedRowIds(batchRows.map((r) => r.id))
    }
  }

  const handleToggleSelectRow = (id: string) => {
    setSelectedRowIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const handleRowAccountChange = async (rowId: string, accountId: string) => {
    const acc = accounts.find((a) => a.id === accountId)
    const updated = batchRows.map((r) =>
      r.id === rowId
        ? {
            ...r,
            accountId: accountId === "auto" ? undefined : accountId,
            accountName: accountId === "auto" ? undefined : acc?.name,
          }
        : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
  }

  const handleBatchEnableRows = async (enabled: boolean) => {
    if (selectedRowIds.length === 0) return
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id) ? { ...r, enabled } : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(`Đã ${enabled ? "bật" : "tắt"} ${selectedRowIds.length} video đã chọn!`)
  }

  const handleBatchDuplicateRows = async () => {
    if (selectedRowIds.length === 0) return
    const duplicates: BatchRow[] = []
    for (const r of batchRows) {
      if (selectedRowIds.includes(r.id)) {
        duplicates.push({
          ...r,
          id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: `${r.title} (Bản sao)`,
        })
      }
    }
    const updated = [...duplicates, ...batchRows]
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(`Đã nhân bản ${duplicates.length} video thành công!`)
  }

  const handleBatchDeleteRows = async () => {
    if (selectedRowIds.length === 0) return
    const count = selectedRowIds.length
    const updated = batchRows.filter((r) => !selectedRowIds.includes(r.id))
    setBatchRows(updated)
    setSelectedRowIds([])
    await api.saveBatchRows(updated)
    setStatusMessage(`Đã xoá ${count} video đã chọn!`)
  }

  const handleBatchAssignAccount = async (val: string) => {
    if (selectedRowIds.length === 0) return
    let updated: BatchRow[]
    if (val === "round-robin") {
      let aIdx = 0
      updated = batchRows.map((r) => {
        if (selectedRowIds.includes(r.id)) {
          const acc = accounts[aIdx % accounts.length]
          aIdx++
          return {
            ...r,
            accountId: acc?.id,
            accountName: acc?.name,
          }
        }
        return r
      })
      setStatusMessage(`Đã xoay vòng chia đều tài khoản cho ${selectedRowIds.length} video!`)
    } else if (val === "auto") {
      updated = batchRows.map((r) =>
        selectedRowIds.includes(r.id)
          ? { ...r, accountId: undefined, accountName: undefined }
          : r
      )
      setStatusMessage(`Đã chuyển ${selectedRowIds.length} video sang chế độ Tự động (Xoay vòng)!`)
    } else {
      const acc = accounts.find((a) => a.id === val)
      updated = batchRows.map((r) =>
        selectedRowIds.includes(r.id)
          ? { ...r, accountId: val, accountName: acc?.name }
          : r
      )
      setStatusMessage(`Đã gán tài khoản "${acc?.name}" cho ${selectedRowIds.length} video!`)
    }
    setBatchRows(updated)
    await api.saveBatchRows(updated)
  }

  const handleKeepCharacterChange = async (checked: boolean) => {
    setKeepCharacter(checked)
    if (checked && mainKolCount === 0) {
      const nextCount = Math.max(1, selectedKolIds.length || 1)
      setMainKolCount(nextCount)
      saveStudioConfig({ characterMode: "reference", mainKolCount: nextCount })
    } else {
      saveStudioConfig({ characterMode: checked ? "reference" : "generated" })
    }
    if (selectedRowIds.length > 0) {
      const selectedKols = kolList.filter((k) => selectedKolIds.includes(k.id))
      const compactImgs = selectedKols.map((k) => kolImageUrl(k.id))
      const primaryCompact = compactImgs[0] || ""
      const updated = batchRows.map((r) => {
        if (!selectedRowIds.includes(r.id) || ["queued", "rendering", "crawling"].includes(r.status)) return r
        if (checked && compactImgs.length > 0) {
          return {
            ...r,
            characterMode: "reference" as const,
            creativePlan: undefined,
            modelImage: primaryCompact,
            kolImage: primaryCompact,
            kolName: selectedKols.map((k) => k.name).join(", "),
            kolImages: compactImgs,
            kolNames: selectedKols.map((k) => k.name),
          }
        }
        return generatedCharacters(r) as BatchRow
      })
      setBatchRows(updated)
      scheduleSaveBatchRows(updated)
      setStatusMessage(
        checked
          ? `Đã bật dùng KOL đã chọn cho ${selectedRowIds.length} thẻ đã tích!`
          : `Đã chuyển ${selectedRowIds.length} thẻ đã tích sang Nhân vật AI!`
      )
      return
    }
    setStatusMessage(checked ? "Sản phẩm mới dùng KOL đã chọn (không đổi thẻ có sẵn)." : "Sản phẩm mới dùng Nhân vật AI (không đổi thẻ có sẵn).")
  }

  const handleRowRatioChange = (rowId: string, ratio: string) => {
    const updated = batchRows.map((r) => (r.id === rowId ? { ...r, aspectRatio: ratio } : r))
    setBatchRows(updated)
    scheduleSaveBatchRows(updated)
  }

  const handleRowCrowdChange = (rowId: string, num: number) => {
    const updated = batchRows.map((r) => (r.id === rowId ? { ...r, crowdExtras: num } : r))
    setBatchRows(updated)
    scheduleSaveBatchRows(updated)
  }

  const handleRowTogglePov = (rowId: string) => {
    const target = batchRows.find((r) => r.id === rowId)
    if (!target) return
    const isRowPov = (target.povPercent !== undefined && target.povPercent >= 100) || target.cameraFocus === "pov"
    const isRowProductFirst = !isRowPov && ((target.povPercent !== undefined && target.povPercent >= 40) || target.cameraFocus === "balanced")
    const nextMode: "balanced" | "kol" | "pov" = isRowPov
      ? "balanced"
      : isRowProductFirst
      ? "kol"
      : "pov"
    const { nextFocus, nextPercent } = applyVideoMode(nextMode)
    const updated = batchRows.map((r) =>
      r.id === rowId ? { ...r, povPercent: nextPercent, cameraFocus: nextFocus } : r
    )
    setBatchRows(updated)
    scheduleSaveBatchRows(updated)
  }

  const handleRowToggleVoiceover = (rowId: string) => {
    const updated = batchRows.map((r) =>
      r.id === rowId ? { ...r, voiceover: r.voiceover === false, voiceEngine: "none" as const } : r
    )
    setBatchRows(updated)
    scheduleSaveBatchRows(updated)
  }

  const handleBatchAssignModel = async (apply: boolean) => {
    if (selectedRowIds.length === 0) return
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id) && !["queued","rendering","crawling"].includes(r.status)
        ? apply ? { ...r, characterMode: "reference" as const, modelImage, creativePlan: undefined } : generatedCharacters(r) as BatchRow
        : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(
      apply
        ? `Đã gán chân dung KOL cho ${selectedRowIds.length} video đã chọn!`
        : `Đã huỷ gán KOL cho ${selectedRowIds.length} video đã chọn!`
    )
  }

  const handleRowDurationChange = async (rowId: string, dur: string) => {
    const updated = batchRows.map((r) =>
      r.id === rowId ? { ...r, duration: dur } : r
    )
    setBatchRows(updated)
    scheduleSaveBatchRows(updated)
  }

  const handleBatchChangeDuration = async (dur: string) => {
    if (selectedRowIds.length === 0) return
    const updated = batchRows.map((r) =>
      selectedRowIds.includes(r.id) ? { ...r, duration: dur } : r
    )
    setBatchRows(updated)
    await api.saveBatchRows(updated)
    setStatusMessage(`Đã cập nhật thời lượng ${dur} cho ${selectedRowIds.length} video đã chọn!`)
  }

  // View Mode & Filter State
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards")
  const [activeTabFilter, setActiveTabFilter] = useState<"all" | "rendering" | "done">("all")

  // Load view mode preference from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem("muse_studio_view_mode_v2")
      if (saved === "cards" || saved === "table") {
        setViewMode(saved)
      } else {
        setViewMode("cards")
      }
    } catch {}
  }, [])

  const startBatchRef = useRef(handleStartBatch)
  startBatchRef.current = handleStartBatch
  useEffect(() => {
    const unrenderedCount = selectedRowIds.length > 0
      ? batchRows.filter((r) => selectedRowIds.includes(r.id) && r.status !== "rendering" && r.status !== "queued").length
      : batchRows.filter((r) => r.status !== "rendering" && r.status !== "queued").length
    const isRenderingAny = batchRows.some((r) => r.status === "rendering" || r.status === "crawling" || r.status === "queued")
    onRegisterBatchAction?.({
      startRender: () => startBatchRef.current(),
      videoCount: unrenderedCount,
      isRendering: isRenderingAny,
    })
  }, [batchRows, selectedRowIds, onRegisterBatchAction])

  const handleToggleViewMode = (mode: "cards" | "table") => {
    setViewMode(mode)
    try {
      localStorage.setItem("muse_studio_view_mode_v2", mode)
    } catch {}
  }

  // Duplicate a single row
  const handleDuplicateSingleRow = async (row: BatchRow) => {
    const clone: BatchRow = {
      ...row,
      creativePlan: undefined,
      creativeOriginalSettings: undefined,
      id: `row_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: `${row.title} (Bản sao)`,
      status: "idle",
      progress: 0,
      progress_text: undefined,
      taskId: undefined,
      videoUrl: undefined,
      renderStartedAt: undefined,
      renderDurationSec: undefined,
    }
    const idx = batchRows.findIndex((r) => r.id === row.id)
    const updated = [...batchRows]
    if (idx >= 0) {
      updated.splice(idx + 1, 0, clone)
    } else {
      updated.push(clone)
    }
    setBatchRows(updated)
    await api.saveBatchRows(updated).catch(() => {})
    setStatusMessage(`Đã nhân bản "${row.title}"!`)
  }

  // Handle opening video modal with playable signed URL
  const handleOpenVideo = async (row: BatchRow) => {
    // 1. Try to find in mediaList by taskId or matching product title/filename
    const matchedMedia = mediaList.find(
      (m) =>
        (row.taskId && m.task_id === row.taskId) ||
        (row.title && m.product_title && m.product_title.toLowerCase().trim() === row.title.toLowerCase().trim()) ||
        (row.videoUrl && m.url && m.url.includes(encodeURIComponent(row.videoUrl.split("/").pop() || ""))) ||
        (row.videoUrl && m.name && row.videoUrl.includes(m.name))
    )

    let finalUrl = matchedMedia?.url || row.videoUrl || ""
    let byNameMedia: MediaItem | undefined
    if (finalUrl) {
      if (!finalUrl.startsWith("http://") && !finalUrl.startsWith("https://")) {
        try {
          finalUrl = await api.getSignedMediaUrl(finalUrl)
        } catch (e) {
          console.warn("Could not get signed url:", e)
        }
      } else if (!finalUrl.includes("signature=")) {
        try {
          finalUrl = await api.getSignedMediaUrl(finalUrl)
        } catch (e) {
          console.warn("Could not re-sign url:", e)
        }
      }
    } else {
      // If row has no videoUrl, try to find any video matching title
      byNameMedia = mediaList.find(
        (m) => m.type === "video" && m.name.toLowerCase().includes(row.title.toLowerCase().slice(0, 15))
      )
      if (byNameMedia) {
        finalUrl = byNameMedia.url
      }
    }

    if (!finalUrl) {
      alert("Chưa tìm thấy file video đã hoàn thành trên hệ thống.")
      return
    }

    const targetFilename =
      matchedMedia?.name ||
      byNameMedia?.name ||
      (row.videoUrl ? row.videoUrl.split("/").pop()?.split("?")[0] : "") ||
      ""

    setPreviewVideo({
      url: finalUrl,
      title: row.title,
      name: `${row.title}.mp4`,
      filename: targetFilename,
      size: matchedMedia?.size,
    })
  }

  // Filtered rows based on search and status
  const filteredRows = batchRows.filter((row) => {
    // 1. Text search
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim()
      const matchTitle = (row.title || "").toLowerCase().includes(q)
      const matchSpecs = (row.specs_text || "").toLowerCase().includes(q)
      const matchUrl = (row.shopeeUrl || "").toLowerCase().includes(q)
      if (!matchTitle && !matchSpecs && !matchUrl) return false
    }
    // 2. Tab filter
    if (activeTabFilter === "rendering") {
      return row.status === "rendering" || row.status === "crawling" || row.status === "queued"
    }
    if (activeTabFilter === "done") {
      return row.status === "done" || !!row.videoUrl
    }
    return true
  })

  const rowActionsRef = useRef({
    handleToggleSelectRow,
    handleOpenImagePicker,
    setViewSpecsRow,
    setKolPickerRow,
    handleRowPresetChange,
    handleRowNicheChange,
    handleRowTogglePov,
    handleRowToggleVoiceover,
    handleRowCrowdChange,
    handleOpenSettingDialog,
    handleRowAccountChange,
    handleRowRatioChange,
    handleRowDurationChange,
    handleStopRowTask,
    handleOpenVideo,
    handleRenderSingleRow,
    showErrorToast,
    handleDuplicateSingleRow,
    handleDeleteRow,
  })
  rowActionsRef.current = {
    handleToggleSelectRow,
    handleOpenImagePicker,
    setViewSpecsRow,
    setKolPickerRow,
    handleRowPresetChange,
    handleRowNicheChange,
    handleRowTogglePov,
    handleRowToggleVoiceover,
    handleRowCrowdChange,
    handleOpenSettingDialog,
    handleRowAccountChange,
    handleRowRatioChange,
    handleRowDurationChange,
    handleStopRowTask,
    handleOpenVideo,
    handleRenderSingleRow,
    showErrorToast,
    handleDuplicateSingleRow,
    handleDeleteRow,
  }

  const onCardToggleSelect = useCallback((id: string) => rowActionsRef.current.handleToggleSelectRow(id), [])
  const onCardOpenImagePicker = useCallback((row: BatchRow) => rowActionsRef.current.handleOpenImagePicker(row), [])
  const onCardViewSpecs = useCallback((row: BatchRow) => rowActionsRef.current.setViewSpecsRow(row), [])
  const onCardOpenKolPicker = useCallback((row: BatchRow) => rowActionsRef.current.setKolPickerRow(row), [])
  const onCardPresetChange = useCallback((rowId: string, val: string) => rowActionsRef.current.handleRowPresetChange(rowId, val), [])
  const onCardNicheChange = useCallback((rowId: string, nicheId: string) => rowActionsRef.current.handleRowNicheChange(rowId, nicheId), [])
  const onCardTogglePov = useCallback((rowId: string) => rowActionsRef.current.handleRowTogglePov(rowId), [])
  const onCardToggleVoiceover = useCallback((rowId: string) => rowActionsRef.current.handleRowToggleVoiceover(rowId), [])
  const onCardCrowdChange = useCallback((rowId: string, num: number) => rowActionsRef.current.handleRowCrowdChange(rowId, num), [])
  const onCardOpenSetting = useCallback((row: BatchRow) => rowActionsRef.current.handleOpenSettingDialog(row), [])
  const onCardAccountChange = useCallback((rowId: string, accountId: string) => rowActionsRef.current.handleRowAccountChange(rowId, accountId), [])
  const onCardRatioChange = useCallback((rowId: string, ratio: string) => rowActionsRef.current.handleRowRatioChange(rowId, ratio), [])
  const onCardDurationChange = useCallback((rowId: string, dur: string) => rowActionsRef.current.handleRowDurationChange(rowId, dur), [])
  const onCardStopTask = useCallback((row: BatchRow) => rowActionsRef.current.handleStopRowTask(row), [])
  const onCardOpenVideo = useCallback((row: BatchRow) => rowActionsRef.current.handleOpenVideo(row), [])
  const onCardRenderSingle = useCallback((row: BatchRow) => rowActionsRef.current.handleRenderSingleRow(row), [])
  const onCardOpenError = useCallback((row: BatchRow) => rowActionsRef.current.showErrorToast(row), [])
  const onCardDuplicateSingle = useCallback((row: BatchRow) => rowActionsRef.current.handleDuplicateSingleRow(row), [])
  const onCardDeleteSingle = useCallback((rowId: string) => rowActionsRef.current.handleDeleteRow(rowId), [])

  const kolImageById = useMemo(
    () => Object.fromEntries(kolList.map((k) => [k.id, k.image])),
    [kolList]
  )

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start w-full pb-16">
      {/* =========================================================================
          LEFT COLUMN: STUDIO CONTROL DECK (360px - 380px)
          ========================================================================= */}
      <aside aria-busy={rowsLoadState === "loading"} className={`w-full lg:w-[380px] xl:w-[410px] shrink-0 flex flex-col gap-3 pb-8 ${rowsLoadState !== "ready" ? "pointer-events-none opacity-70" : ""}`}>
        <fieldset disabled={rowsLoadState !== "ready"} className="min-w-0 border-0 p-0 m-0 flex flex-col gap-3">
        {/* 1. NẠP LINK SHOPEE */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3 shadow-2xs flex flex-col gap-2">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-orange-100 text-orange-600">
                <ShopeeIcon className="h-3.5 w-3.5 fill-current" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Dán Link Shopee Hàng Loạt
                </h3>
              </div>
            </div>
            <Badge variant="outline" className="border-orange-200 text-orange-700 bg-orange-50/60 text-[9.5px]">
              Auto CDP
            </Badge>
          </div>

          <Textarea
            rows={2}
            placeholder="Dán link sản phẩm Shopee tại đây (mỗi link 1 dòng)...&#10;https://shopee.vn/product/...&#10;https://vn.shp.ee/..."
            value={linksText}
            onChange={(e) => setLinksText(e.target.value)}
            className="font-mono text-xs border-slate-200 focus:border-orange-500 focus:ring-orange-500/10 min-h-[55px] rounded-xl"
          />

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5 overflow-hidden">
              {statusMessage ? (
                <span className="text-[10.5px] text-orange-600 font-medium truncate" title={statusMessage}>
                  {statusMessage}
                </span>
              ) : (
                <span className="text-[10px] text-slate-400">
                  {linksText.trim() ? `${linksText.trim().split('\n').filter(Boolean).length} link đã nhập` : "Chưa nhập link"}
                </span>
              )}
            </div>
            <Button
              variant="shopee"
              size="sm"
              onClick={handleExtract}
              disabled={isExtracting || !linksText.trim()}
              className="gap-1.5 text-xs font-bold shadow-xs rounded-xl h-8 shrink-0 ml-auto"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isExtracting ? "animate-spin" : ""}`} />
              <span>{isExtracting ? "Đang bóc..." : "Bóc Tách CDP"}</span>
            </Button>
          </div>
        </div>

        {/* 2. DIỄN VIÊN & LỜI THOẠI AI */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-2xs flex flex-col gap-2.5">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  Diễn Viên & Lời Thoại
                </h3>
                <p className="text-xs text-slate-500">
                  Khoá nhân vật & thiết lập giọng nói
                </p>
              </div>
            </div>
            <div
              role="group"
              aria-label="Nhân vật mặc định cho sản phẩm mới"
              className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0 whitespace-nowrap"
            >
              <button
                type="button"
                aria-pressed={keepCharacter}
                onClick={() => { void handleKeepCharacterChange(true) }}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                  keepCharacter ? "bg-indigo-600 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                KOL của bạn
              </button>
              <button
                type="button"
                aria-pressed={!keepCharacter}
                onClick={() => { void handleKeepCharacterChange(false) }}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                  !keepCharacter ? "bg-indigo-600 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Nhân vật AI
              </button>
            </div>
          </div>

          {/* First-person POV Notice Banner */}
          {(povPercent === 100 || cameraFocus === "pov") && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-purple-50 border border-purple-200 text-purple-900 text-xs animate-in fade-in">
              <span className="text-base">🎥</span>
              <div className="flex flex-col">
                <span className="font-bold text-purple-800">Đang bật POV (Góc nhìn thứ 1)</span>
                <span className="text-[11px] text-purple-600">Camera đặt tại tầm mắt nhìn thẳng xuống đôi tay thao tác sản phẩm; tự động ẩn mặt KOL chính.</span>
              </div>
            </div>
          )}

          {/* KOL Avatars Ribbon & Main KOL Count Selector */}
          <div className={`flex flex-col gap-2 transition-opacity ${povPercent === 100 || cameraFocus === "pov" ? "opacity-35 pointer-events-none grayscale" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 uppercase whitespace-nowrap">
                Số KOL chính:
              </span>
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200 flex-1 max-w-[235px]">
                {[0, 1, 2, 3].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => handleMainKolCountChange(cnt)}
                    className={`flex-1 py-1 px-1 rounded-md text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                      mainKolCount === cnt
                        ? cnt === 0
                          ? "bg-slate-800 text-white shadow-2xs"
                          : "bg-indigo-600 text-white shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                    title={
                      cnt === 0
                        ? "0 KOL lộ mặt: sản phẩm hiện chính, người giới thiệu đứng cạnh máy quay thuyết minh & đưa tay vào thao tác (vẫn giữ diễn viên phụ)"
                        : `Video có đúng ${cnt} KOL chính nói & diễn chính; nhân vật phụ chỉ ở nền`
                    }
                  >
                    {cnt} KOL
                  </button>
                ))}
              </div>
            </div>

            {mainKolCount === 0 && povPercent < 100 && cameraFocus !== "pov" && (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-700 bg-slate-100 border border-slate-200 rounded-lg p-1.5 font-medium leading-tight">
                <span>📦</span>
                <span>
                  <strong>0 KOL (Sản phẩm chính):</strong> Không lộ mặt KOL, góc máy đặt thẳng/toàn cảnh vào sản phẩm + đưa tay vào thao tác, vẫn giữ diễn viên phụ hậu cảnh.
                </span>
              </div>
            )}

            {(!keepCharacter || selectedKolIds.length === 0 || mainKolCount === 0) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600 uppercase whitespace-nowrap">
                  {mainKolCount === 0 ? "Giọng đọc AI:" : "Giới tính AI:"}
                </span>
                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 flex-1 max-w-[215px]">
                  {(mainKolCount <= 1
                    ? [
                        { id: "auto" as const, label: "Ngẫu nhiên" },
                        { id: "male" as const, label: "1 Nam" },
                        { id: "female" as const, label: "1 Nữ" },
                      ]
                    : [
                        { id: "mixed" as const, label: "Nam + Nữ" },
                        { id: "male" as const, label: `${mainKolCount} Nam` },
                        { id: "female" as const, label: `${mainKolCount} Nữ` },
                      ]
                  ).map((opt) => {
                    const active =
                      mainKolCount <= 1
                        ? (aiGenderMix === "mixed" ? "auto" : aiGenderMix) === opt.id
                        : (aiGenderMix === "auto" ? "mixed" : aiGenderMix) === opt.id
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleAiGenderMixChange(opt.id)}
                        className={`flex-1 py-1 px-1.5 rounded-md text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                          active
                            ? "bg-indigo-600 text-white shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                        title={`Tổ hợp giới tính nhân vật AI: ${opt.label}`}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-600 uppercase">
                Thư Viện KOL ({kolList.length}):
              </span>
              {kolList.length > 0 && (selectedKolIds.length > 0 || modelImage) && (
                <button
                  type="button"
                  onClick={() => {
                    const selectedKols = kolList.filter((k) => selectedKolIds.includes(k.id))
                    const compactImgs = selectedKols.map((k) => kolImageUrl(k.id))
                    const primaryImg = compactImgs[0] || ""
                    if (primaryImg && batchRows.length > 0) {
                      const updated = batchRows.map((r) => ["queued","rendering","crawling"].includes(r.status) ? r : ({
                        ...r,
                        characterMode: "reference" as const, creativePlan: undefined,
                        modelImage: primaryImg,
                        kolImage: primaryImg,
                        kolName: selectedKols.map((k) => k.name).join(", "),
                        kolImages: compactImgs,
                        kolNames: selectedKols.map((k) => k.name),
                      }))
                      setBatchRows(updated)
                      scheduleSaveBatchRows(updated)
                      setStatusMessage(`Đã gán ${selectedKols.length || 1} KOL cho tất cả video!`)
                    }
                  }}
                  className="text-xs text-indigo-600 hover:text-indigo-700 font-semibold cursor-pointer whitespace-nowrap"
                >
                  Gán cho tất cả
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
              {/* Add KOL Button */}
              <div className="relative h-12 w-12 rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/50 hover:bg-indigo-50 flex flex-col items-center justify-center overflow-hidden shrink-0 group cursor-pointer transition shadow-2xs">
                <Plus className="h-4 w-4 text-indigo-600 group-hover:scale-110 transition" />
                <span className="text-[9px] font-bold text-indigo-600">Thêm</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleModelUpload}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  title="Tải thêm ảnh chân dung KOL (hỗ trợ chọn nhiều ảnh)"
                />
              </div>

              {/* Uploaded KOLs */}
              {kolList.map((kol) => {
                const selectedIndex = selectedKolIds.indexOf(kol.id)
                const isSelected = keepCharacter && selectedIndex !== -1
                const displayNum = selectedIndex !== -1 ? selectedIndex + 1 : 1
                return (
                  <div
                    key={kol.id}
                    onClick={() => handleSelectKol(kol)}
                    className={`relative group h-12 w-12 shrink-0 rounded-xl overflow-hidden border-2 cursor-pointer transition-all ${
                      isSelected
                        ? "border-indigo-600 ring-2 ring-indigo-500/40 shadow-xs"
                        : "border-slate-200 hover:border-slate-400 opacity-75 hover:opacity-100"
                    }`}
                    title={`${kol.name}. Click để chọn / bỏ chọn (Tối đa 3 KOL)`}
                  >
                    <img src={kol.image} alt={kol.name} className="h-full w-full object-cover" />
                    {isSelected && (
                      <div className="absolute top-0.5 right-0.5 bg-indigo-600 text-white rounded-md px-1 py-0.2 text-[8px] font-black shadow-2xs leading-tight">
                        {selectedKolIds.length > 1 ? `KOL ${displayNum}` : "✓"}
                      </div>
                    )}
                    <button
                      onClick={(e) => handleDeleteKol(kol.id, e)}
                      className="absolute bottom-0 inset-x-0 bg-slate-900/80 text-white text-[8px] py-0.5 text-center opacity-0 group-hover:opacity-100 transition hover:bg-rose-600 font-semibold"
                      title="Xoá KOL"
                    >
                      Xoá
                    </button>
                  </div>
                )
              })}
            </div>

            {kolList.length > 0 && (
              <div className="flex items-center justify-between text-xs text-slate-500 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100">
                <div className="flex items-center gap-1.5 truncate">
                  <UserCheck className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                  <span className="truncate">
                    {mainKolCount === 0 ? (
                      <span className="text-slate-700 font-medium">
                        0 KOL chính (Chỉ SP + tay thao tác • Phụ ở nền)
                      </span>
                    ) : !keepCharacter || selectedKolIds.length === 0 ? (
                      <span className="text-slate-700 font-medium">
                        {mainKolCount === 1
                          ? aiGenderMix === "male"
                            ? "1 Nam KOL AI nói & diễn chính • Phụ ở nền"
                            : aiGenderMix === "female"
                            ? "1 Nữ KOL AI nói & diễn chính • Phụ ở nền"
                            : "1 KOL AI chính nói & diễn chính • Phụ ở nền"
                          : aiGenderMix === "male"
                          ? `${mainKolCount} Nam KOL AI chia cảnh riêng mỗi lượt 1 người nói • Chuẩn giọng`
                          : aiGenderMix === "female"
                          ? `${mainKolCount} Nữ KOL AI chia cảnh riêng mỗi lượt 1 người nói • Chuẩn giọng`
                          : `${mainKolCount} KOL AI (Nam/Nữ) chia cảnh riêng mỗi lượt 1 người nói • Chuẩn giọng`}
                      </span>
                    ) : selectedKolIds.length === 1 ? (
                      <>1 KOL chính: <b className="text-slate-800">{kolList.find((k) => k.id === selectedKolIds[0])?.name || "KOL #1"}</b> (1 người nói chính)</>
                    ) : selectedKolIds.length === 2 ? (
                      <span className="text-indigo-700 font-bold">👥 2 KOL chính: {selectedKolIds.map(id => kolList.find(k => k.id === id)?.name).filter(Boolean).join(" & ")}</span>
                    ) : (
                      <span className="text-purple-700 font-bold">👨‍👩‍👧 3 KOL chính: {selectedKolIds.map(id => kolList.find(k => k.id === id)?.name).filter(Boolean).join(", ")}</span>
                    )}
                  </span>
                </div>
                <span className="text-xs text-emerald-600 font-bold shrink-0 whitespace-nowrap">✓ Đã lưu</span>
              </div>
            )}
          </div>

          {/* Voiceover & Language Selectors */}
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
            {/* Voiceover */}
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Lời thoại:</span>
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => handleVoiceoverClick(true)}
                  className={`flex-1 py-1 rounded-md text-xs font-bold transition whitespace-nowrap ${
                    voiceover ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                  title="Có hội thoại Muse gốc"
                >
                  🎙️ Có
                </button>
                <button
                  type="button"
                  onClick={() => handleVoiceoverClick(false)}
                  className={`flex-1 py-1 rounded-md text-xs font-bold transition whitespace-nowrap ${
                    !voiceover ? "bg-amber-500 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                  title="Không lời thoại (chỉ nhạc nền & âm thanh unboxing)"
                >
                  🔇 Tắt
                </button>
              </div>
            </div>

            {/* Custom Select Language Dropdown (15 languages) */}
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Ngôn ngữ:</span>
              <Select value={videoLanguage} onValueChange={handleLanguageChange}>
                <SelectTrigger className="w-full h-8 text-xs font-semibold rounded-xl bg-white border-slate-200 px-2.5">
                  <div className="flex items-center gap-1.5 truncate">
                    <span className="text-sm shrink-0">{LANGUAGE_OPTIONS.find((l) => l.id === videoLanguage)?.flag || "🇻🇳"}</span>
                    <span className="truncate">{LANGUAGE_OPTIONS.find((l) => l.id === videoLanguage)?.shortName || "Tiếng Việt"}</span>
                  </div>
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {LANGUAGE_OPTIONS.map((lang) => (
                    <SelectItem key={lang.id} value={lang.id} className="text-xs">
                      <span className="flex items-center gap-2">
                        <span className="text-sm">{lang.flag}</span>
                        <span className="font-medium text-slate-800">{lang.name}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* F5-TTS Voice Engine, Preset & FFmpeg Ducking Controls */}
          {voiceover && (
            <div className="flex flex-col gap-2 pt-2 border-t border-slate-100 animate-in fade-in duration-200">
              <div className="rounded-lg border border-indigo-100 bg-indigo-50 p-3 text-xs text-indigo-900">
                <strong>Muse gốc · Hội thoại nhiều vai</strong>
                <p>Muse tự viết và dựng lời thoại cùng video, giữ giọng từng nhân vật. Luồng mới không lồng TTS một giọng lên hội thoại.</p>
              </div>
              {voiceEngine !== "none" && (
                <>
                  {/* Voice Preset Selector */}
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Mẫu giọng thuyết minh:</span>
                      {selectedKolIds.length > 0 && kolList.find((k) => selectedKolIds.includes(k.id))?.voiceSample && (
                        <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                          ✓ Giọng KOL {kolList.find((k) => selectedKolIds.includes(k.id))?.name}
                        </span>
                      )}
                    </div>
                    <Select value={voicePreset} onValueChange={handleVoicePresetChange}>
                      <SelectTrigger className="w-full h-8 text-xs font-semibold rounded-xl bg-white border-slate-200 px-2.5">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="max-h-72">
                        {VOICE_PRESETS.map((vp) => (
                          <SelectItem key={vp.id} value={vp.id} className="text-xs">
                            <div className="flex items-center justify-between w-full gap-2">
                              <span className="font-medium text-slate-900">{vp.name}</span>
                              <span className="text-[10px] text-slate-400 font-normal">({vp.badge})</span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-slate-400 leading-tight">
                      {VOICE_PRESETS.find((v) => v.id === voicePreset)?.desc}
                    </p>
                  </div>

                  {/* FFmpeg Smart Ducking Volume Slider (legacy TTS only) */}
                </>
              )}
            </div>
          )}

          {/* Nhạc nền & Âm lượng (luôn hiển thị cho cả Muse gốc & tắt thoại) */}
          <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">🎵 Nhạc nền:</span>
                <span className="text-[10px] font-semibold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200/80">
                  {bgmGenre === "auto" ? "Tự động" : BGM_GENRE_OPTIONS.find((g) => g.id === bgmGenre)?.label.replace(/^[^ ]+\s/, "") || bgmGenre}
                </span>
              </div>
              <Select value={bgmGenre} onValueChange={handleBgmGenreChange}>
                <SelectTrigger className="w-full h-8 text-xs font-semibold rounded-xl bg-white border-slate-200 px-2.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BGM_GENRE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id} className="text-xs font-medium">
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {bgmGenre !== "off" && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">🔊 Âm lượng nhạc nền:</span>
                  <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200/80 tabular-nums">
                    {Math.round(duckVolume * 100)}%
                  </span>
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="text-[11px] font-bold text-slate-400 whitespace-nowrap">0%</span>
                  <input
                    type="range"
                    min="0"
                    max="60"
                    step="5"
                    value={Math.round(duckVolume * 100)}
                    onChange={(e) => handleDuckVolumeChange(parseInt(e.target.value, 10) / 100)}
                    className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                  />
                  <span className="text-[11px] font-bold text-slate-400 whitespace-nowrap">60%</span>
                </div>
                <span className="text-[10px] text-slate-400 leading-tight">
                  {voiceover
                    ? `Giữ nhạc nền dịu ~${Math.round(duckVolume * 100)}% dưới thoại, tự hợp sản phẩm, bối cảnh & kịch bản.`
                    : `Mức nhạc nền ~${Math.round(duckVolume * 100)}% hài hòa cùng tiếng thao tác sản phẩm thật.`}
                </span>
              </div>
            )}

            {bgmGenre !== "off" && (
              <div className="rounded-lg border border-sky-200/80 bg-sky-50/70 px-2.5 py-1.5 text-[10px] text-sky-900 leading-snug">
                <strong>Nhạc AI gốc vẫn chạy được Ads hợp tác:</strong> Tool tự khóa nhạc cụ <em>không lời</em>; khi đăng Reels lên Facebook, giữ nguyên âm thanh gốc, <strong>không</strong> chọn thêm nhạc thư viện Facebook.
              </div>
            )}
          </div>

          {/* Chuẩn Meta Partnership Ads & Reels */}
          <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="text-xs font-bold text-slate-700 uppercase whitespace-nowrap">
                  🛡️ Chuẩn Meta Ads
                </span>
                <span className="text-[10px] font-semibold text-emerald-700">
                  {adReady ? "Bật cho video mới · Partnership Ready" : "Đang tắt · Quay tự do"}
                </span>
              </div>
              <Switch
                checked={adReady}
                onCheckedChange={handleAdReadyChange}
                aria-label="Chuẩn Meta Ads"
              />
            </div>
            <p className="text-[10px] text-slate-500 leading-snug">
              Khóa nhạc cụ không lời, cấm watermark/tem giả, giữ Safe Frame Reels, lọc cam kết cấm và tự chuẩn hóa MP4 (H.264 + AAC 48kHz -14 LUFS) cho video mới.
            </p>
          </div>

          {/* Diễn viên quần chúng */}
          <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap flex items-center gap-1.5">
                <span>👥 Diễn viên quần chúng:</span>
                <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                  crowdExtras < 0
                    ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                    : crowdExtras > 0
                    ? "bg-amber-50 text-amber-700 border-amber-200"
                    : "bg-slate-50 text-slate-500 border-slate-200"
                }`}>
                  {crowdExtras < 0 ? "✨ Tự động theo kịch bản" : crowdExtras === 0 ? "Chỉ KOL chính" : `+${crowdExtras} người phụ`}
                </span>
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
              {[-1, 0, 3, 5, 10, 20].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => handleCrowdExtrasChange(num)}
                  className={`py-1 px-1.5 rounded-md text-[11px] font-bold transition whitespace-nowrap text-center cursor-pointer ${
                    crowdExtras === num
                      ? num < 0
                        ? "bg-indigo-600 text-white shadow-2xs"
                        : "bg-amber-500 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                  }`}
                  title={
                    num < 0
                      ? "Tự động chọn số diễn viên phụ phù hợp nhất theo kịch bản & bối cảnh"
                      : num === 0
                      ? "Không có diễn viên quần chúng (chỉ KOL chính)"
                      : `Thêm ~${num} diễn viên quần chúng phụ trong bối cảnh`
                  }
                >
                  {num < 0 ? "✨ Tự động" : num === 0 ? "0 (Tắt)" : `${num} người`}
                </button>
              ))}
            </div>
            {crowdExtras < 0 ? (
              <p className="text-[10.5px] text-indigo-700 bg-indigo-50/80 border border-indigo-200/60 rounded-lg p-1.5 font-medium leading-tight animate-in fade-in">
                ✨ <strong>Tự động theo kịch bản & bối cảnh:</strong> tự đặt 0 người cho góc cận/ASMR/phòng riêng, 4–8 người cho quán/phố/tiểu phẩm, 12+ người cho kho xưởng/khan hiếm.
              </p>
            ) : crowdExtras > 0 && (
              <p className="text-[10.5px] text-amber-700 bg-amber-50/80 border border-amber-200/60 rounded-lg p-1.5 font-medium leading-tight animate-in fade-in">
                💡 <strong>{crowdExtras} diễn viên quần chúng</strong> xuất hiện tự nhiên trong bối cảnh (người đi đường, khách mua sắm, bạn bè xung quanh,...). Chỉ <strong>{selectedKolIds.length || 1} KOL chính</strong> đảm nhận diễn & thoại chính.
              </p>
            )}
          </div>
        </div>

        {/* 3. PHONG CÁCH & GÓC QUAY */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3 shadow-2xs flex flex-col gap-2">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
                <Film className="h-3.5 w-3.5" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Phong Cách & Chế Độ Quay
                </h3>
              </div>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
              ✨ Auto Niche
            </span>
          </div>

          {/* CHẾ ĐỘ QUAY VIDEO: 2 TUỲ CHỌN [ 👤 KOL REVIEW ] & [ 🎥 POV ] */}
          <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5 whitespace-nowrap">
                <span>Chế độ quay:</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  povPercent === 100 || cameraFocus === "pov"
                    ? "bg-purple-100 text-purple-700 border border-purple-200"
                    : cameraFocus === "balanced" || povPercent >= 40
                    ? "bg-emerald-100 text-emerald-700 border border-emerald-200"
                    : "bg-blue-100 text-blue-700 border border-blue-200"
                }`}>
                  {povPercent === 100 || cameraFocus === "pov"
                    ? "🎥 POV (Góc thứ 1)"
                    : cameraFocus === "balanced" || povPercent >= 40
                    ? "⚖️ Tập trung SP"
                    : "🎬 Góc toàn / KOL"}
                </span>
              </span>
              <span className="text-[11px] font-medium text-slate-500 truncate max-w-[165px]">
                {povPercent === 100 || cameraFocus === "pov"
                  ? "Tầm mắt xuống đôi tay"
                  : mainKolCount === 0
                  ? "Toàn/cận SP + Tay (0 KOL)"
                  : cameraFocus === "balanced" || povPercent >= 40
                  ? "SP 70% tiền cảnh · Làm + Nói"
                  : "Toàn/trung cảnh KOL + SP"}
              </span>
            </div>

            {/* 3 Nút tuỳ chọn Tập trung SP (Làm + Nói) / Góc toàn / POV (Góc thứ 1) */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => handleVideoModeChange("balanced")}
                className={`relative flex flex-col items-start p-2 rounded-xl border text-left transition-all cursor-pointer ${
                  povPercent < 100 && cameraFocus !== "pov" && (cameraFocus === "balanced" || povPercent >= 40)
                    ? "bg-emerald-50/90 border-emerald-400 text-emerald-950 shadow-xs ring-2 ring-emerald-500/20"
                    : "bg-white border-slate-200/80 text-slate-600 hover:bg-slate-100/70 hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-[11px] font-bold flex items-center gap-1 leading-tight">
                    <span>⚖️</span>
                    <span>Tập trung SP</span>
                  </span>
                  {povPercent < 100 && cameraFocus !== "pov" && (cameraFocus === "balanced" || povPercent >= 40) && (
                    <span className="h-2 w-2 rounded-full bg-emerald-600 ring-2 ring-emerald-200 shrink-0" />
                  )}
                </div>
                <p className="text-[9.5px] text-slate-500 mt-1 leading-tight">
                  SP chiếm 70% tiền cảnh; KOL nghiêng bên vừa làm vừa nói.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleVideoModeChange("kol")}
                className={`relative flex flex-col items-start p-2 rounded-xl border text-left transition-all cursor-pointer ${
                  povPercent < 40 && cameraFocus === "kol"
                    ? "bg-blue-50/90 border-blue-400 text-blue-900 shadow-xs ring-2 ring-blue-500/20"
                    : "bg-white border-slate-200/80 text-slate-600 hover:bg-slate-100/70 hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-[11px] font-bold flex items-center gap-1 leading-tight">
                    <span>🎬</span>
                    <span>Góc toàn / KOL</span>
                  </span>
                  {povPercent < 40 && cameraFocus === "kol" && (
                    <span className="h-2 w-2 rounded-full bg-blue-600 ring-2 ring-blue-200 shrink-0" />
                  )}
                </div>
                <p className="text-[9.5px] text-slate-500 mt-1 leading-tight">
                  Toàn/trung cảnh thấy rõ cả người &amp; SP (hoặc 0 KOL).
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleVideoModeChange("pov")}
                className={`relative flex flex-col items-start p-2 rounded-xl border text-left transition-all cursor-pointer ${
                  povPercent === 100 || cameraFocus === "pov"
                    ? "bg-purple-50/90 border-purple-400 text-purple-900 shadow-xs ring-2 ring-purple-500/20"
                    : "bg-white border-slate-200/80 text-slate-600 hover:bg-slate-100/70 hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-[11px] font-bold flex items-center gap-1 leading-tight">
                    <span>🎥</span>
                    <span>POV (Góc 1)</span>
                  </span>
                  {(povPercent === 100 || cameraFocus === "pov") && (
                    <span className="h-2 w-2 rounded-full bg-purple-600 ring-2 ring-purple-200 shrink-0" />
                  )}
                </div>
                <p className="text-[9.5px] text-slate-500 mt-1 leading-tight">
                  Tầm mắt nhìn thẳng xuống 2 tay (0 KOL lộ mặt).
                </p>
              </button>
            </div>

            {/* Contextual notice */}
            {povPercent < 100 && cameraFocus !== "pov" ? (
              <div className={`flex items-center gap-1.5 text-[11px] rounded-lg p-1.5 font-medium leading-tight border ${
                cameraFocus === "balanced" || povPercent >= 40
                  ? "text-emerald-800 bg-emerald-50/80 border-emerald-200/70"
                  : "text-blue-700 bg-blue-50/80 border-blue-200/70"
              }`}>
                <span>💡</span>
                <span>
                  {mainKolCount === 0 ? (
                    <>
                      <strong>0 KOL · Máy quay tự do:</strong> Đặt máy thẳng/toàn cảnh tập trung sản phẩm, người dẫn đứng cạnh thuyết minh &amp; đưa tay vào thao tác (hỗ trợ diễn viên phụ).
                    </>
                  ) : cameraFocus === "balanced" || povPercent >= 40 ? (
                    <>
                      <strong>Product-First Demo (Kiểu 0:12):</strong> SP chiếm ~70% tiền cảnh sắc nét; KOL đứng/cúi góc nghiêng 3/4 bên cạnh vừa làm thật vừa nói, KHÔNG chĩa sát mặt selfie.
                    </>
                  ) : (
                    <>
                      <strong>Đạo diễn tuần tự &amp; Phục trang ngách:</strong>{" "}
                      {selectedKolIds.length >= 3
                        ? "Hook 1 người ➔ POV cận cảnh ➔ Duo test ➔ Toàn nhóm chốt hạ"
                        : selectedKolIds.length === 2
                        ? "Phân vai: Người hoài nghi vs Người trải nghiệm chứng minh"
                        : "Trung cảnh KOL + SP"} • Cấm quay cận mặt đẩy SP ra nền.
                    </>
                  )}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[11px] text-purple-700 bg-purple-50/80 border border-purple-200/70 rounded-lg p-1.5 font-medium leading-tight">
                <span>🎥</span>
                <span>
                  <strong>POV Góc nhìn thứ 1:</strong> Máy quay nhìn thẳng xuống 2 bàn tay thao tác sản phẩm như chính người xem đang trải nghiệm (vẫn hỗ trợ diễn viên phụ hậu cảnh).
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-100">
            <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Kịch bản chính:</span>
            <Select value={selectedPreset} onValueChange={handlePresetChange}>
              <SelectTrigger className="w-full h-8 text-xs font-semibold rounded-xl bg-white border-slate-200">
                <SelectValue placeholder="Chọn phong cách review..." />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value="auto" className="text-xs font-bold text-indigo-700">
                  ✨ Tự động theo SP (Khuyên dùng)
                </SelectItem>
                {REVIEW_PRESETS.map((preset) => (
                  <SelectItem key={preset.id} value={preset.id} className="text-xs">
                    {preset.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Textarea
              rows={2}
              disabled={selectedPreset === "auto"}
              value={customPrompt}
              onChange={(e) => handleCustomPromptChange(e.target.value)}
              placeholder="Prompt kịch bản / ghi chú..."
              className="mt-0.5 text-xs text-slate-700 bg-slate-50/60 border-slate-200 rounded-xl leading-relaxed disabled:opacity-75"
            />
          </div>

          {/* Concurrency Luồng tạo */}
          <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Luồng render song song:</span>
              <Select
                value={concurrency.toString()}
                onValueChange={async (val) => {
                  const n = parseInt(val, 10)
                  setConcurrency(n)
                  try {
                    await api.updateSettings({ maxConcurrency: n })
                    setStatusMessage(`Đã cập nhật: ${n} luồng render song song!`)
                  } catch (e: any) {
                    console.error(e)
                  }
                }}
              >
                <SelectTrigger className="w-[120px] h-8 text-xs font-semibold rounded-lg px-2 bg-white border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 6, 8].map((n) => (
                    <SelectItem key={n} value={n.toString()} className="text-xs">
                      {n} luồng
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 bg-slate-50 border border-slate-200/70 rounded-lg p-1.5 leading-snug">
              <span className="text-amber-500">💡</span>
              <span>Cần thêm {concurrency > 1 ? `${concurrency} Nick Muse` : "nhiều Nick"} ở tab <b>Tài Khoản</b> để render song song nhanh gấp {concurrency}x!</span>
            </div>
          </div>

          {/* Bối cảnh mặc định nhanh */}
          <div className="flex flex-col gap-1.5 pt-1.5 border-t border-slate-100">
            <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Bối cảnh mặc định:</span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleDefaultSettingPreset("")}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
                  !defaultSetting
                    ? "bg-slate-800 text-white border-slate-800 shadow-2xs"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                ✨ Tự động theo SP
              </button>
              <button
                type="button"
                onClick={() => handleDefaultSettingPreset(FACTORY_SETTING_VALUE)}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
                  defaultSetting.toLowerCase().includes("kho sản xuất")
                    ? "bg-emerald-600 text-white border-emerald-600 shadow-2xs"
                    : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                }`}
                title="Kho sản xuất / nhà máy: nhiều công nhân làm việc & nhiều sản phẩm cùng mẫu đang review"
              >
                🏭 Kho sản xuất
              </button>
            </div>
          </div>
        </div>

        {/* 4. THÔNG SỐ VIDEO */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-2xs flex flex-col gap-2.5">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                <SlidersHorizontal className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  Thông Số Video
                </h3>
              </div>
            </div>
          </div>

          {/* Row 1: Ratio & Duration */}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Khung hình:</span>
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                {["9:16", "16:9", "1:1"].map((ratio) => (
                  <button
                    key={ratio}
                    onClick={() => handleRatioClick(ratio)}
                    className={`flex-1 py-1 rounded-md text-xs font-bold transition whitespace-nowrap ${
                      aspectRatio === ratio ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Thời lượng mục tiêu:</span>
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                {["15s", "30s", "40s", "60s"].map((dur) => (
                  <button
                    key={dur}
                    onClick={() => handleDurationClick(dur)}
                    className={`flex-1 py-1 rounded-md text-xs font-bold transition whitespace-nowrap ${
                      duration === dur ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {dur}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Row 2: Video Count & Resolution */}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Số video/SP:</span>
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                {[1, 2, 3, 5].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => handleVideoCountClick(cnt)}
                    className={`flex-1 py-1 rounded-md text-xs font-bold transition whitespace-nowrap ${
                      videoCountPerLink === cnt ? "bg-orange-500 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900"
                    }`}
                    title={`Tạo ${cnt} video cho mỗi SP (tự xoay vòng phong cách)`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-slate-500 uppercase whitespace-nowrap">Độ phân giải:</span>
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                {["720p", "1080p"].map((res) => (
                  <button
                    key={res}
                    onClick={() => handleResolutionClick(res)}
                    className={`flex-1 py-1 rounded-md text-xs font-bold transition whitespace-nowrap ${
                      resolution === res ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {res}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 5. HERO PRIMARY BUTTON: TẠO VIDEO HÀNG LOẠT (Static Bottom, Not Floating) */}
        <div className="pt-2 pb-1">
          <Button
            size="lg"
            onClick={handleStartBatch}
            className="w-full h-11 text-xs font-bold bg-gradient-to-r from-orange-500 via-amber-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 text-white rounded-xl shadow-md hover:shadow-lg transition-all active:scale-98 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current text-white" />
            <span>
              {selectedRowIds.length > 0
                ? `TẠO VIDEO CHO ${selectedRowIds.length} SẢN PHẨM ĐÃ CHỌN`
                : `TẠO VIDEO HÀNG LOẠT (${batchRows.length} VIDEO)`}
            </span>
          </Button>
        </div>
        </fieldset>
      </aside>

      {/* =========================================================================
          RIGHT COLUMN: PRODUCTION WORKSPACE & QUEUE (Flex-1)
          ========================================================================= */}
      <section className="flex-1 min-w-0 flex flex-col gap-3.5">
        {/* Workspace Action Toolbar */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3 px-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
          {/* Left: Bulk Select All, Filter Tabs & Search */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-2 shrink-0" role="group" aria-label="Chọn và kiểm tra sản phẩm">
            {/* Bulk Select All / Deselect All Button */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleToggleSelectAllRows}
              disabled={rowsLoadState !== "ready" || batchRows.length === 0}
              className={`h-8 px-3 text-xs font-bold rounded-xl flex items-center gap-1.5 transition shadow-2xs cursor-pointer ${
                isAllRowsSelected
                  ? "bg-indigo-50 border-indigo-300 text-indigo-700 hover:bg-indigo-100"
                  : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50 hover:text-slate-900"
              }`}
              title={isAllRowsSelected ? "Bỏ chọn tất cả sản phẩm" : "Chọn tất cả sản phẩm"}
            >
              {isAllRowsSelected ? (
                <>
                  <CheckSquare className="h-3.5 w-3.5 text-indigo-600 stroke-[2.5]" />
                  <span>Bỏ chọn</span>
                </>
              ) : (
                <>
                  <Square className="h-3.5 w-3.5 text-slate-400 stroke-[2]" />
                  <span>Chọn tất cả</span>
                </>
              )}
            </Button>

              {selectedRowIds.length > 0 && selectedRecoverableRows.length > 0 && (
                <span title="Kiểm tra các tác vụ lỗi đã gửi trong lựa chọn">
                  <Button type="button" variant="outline" size="sm" className="h-8 rounded-xl gap-1.5 whitespace-nowrap"
                    disabled={recoveryBusy || rowsLoadState !== "ready"} onClick={handleRecoverSelected}>
                    <RefreshCw className={`h-3.5 w-3.5 ${recoveryBusy ? "animate-spin" : ""}`} aria-hidden="true" />
                    {recoveryBusy ? "Đang kiểm tra..." : `Kiểm tra lại (${selectedRecoverableRows.length})`}
                  </Button>
                </span>
              )}
            </div>

            {/* Filter Tabs */}
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setActiveTabFilter("all")}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  activeTabFilter === "all" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Tất cả ({rowsLoadState === "loading" ? "Đang tải" : rowsLoadState === "error" ? "Lỗi tải" : batchRows.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTabFilter("rendering")}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  activeTabFilter === "rendering" ? "bg-white text-blue-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Đang render ({rowsLoadState === "ready" ? batchRows.filter((r) => r.status === "rendering" || r.status === "crawling" || r.status === "queued").length : "—"})
              </button>
              <button
                type="button"
                onClick={() => setActiveTabFilter("done")}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  activeTabFilter === "done" ? "bg-white text-emerald-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Xong ({rowsLoadState === "ready" ? batchRows.filter((r) => r.status === "done" || !!r.videoUrl).length : "—"})
              </button>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                type="text"
                placeholder="Tìm sản phẩm..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 pl-8 pr-2.5 text-xs w-[160px] sm:w-[200px] rounded-xl border-slate-200 bg-slate-50/50 focus:bg-white"
              />
            </div>
          </div>

          {/* Right: Bulk Selection Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            {selectedRowIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 animate-in fade-in">
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                  ✓ {selectedRowIds.length} đã chọn
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleBatchRandomPresets}
                  className="h-7 text-xs font-semibold border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 rounded-lg px-2 gap-1 shadow-2xs"
                  title="Đổi kịch bản ngẫu nhiên cho các video đã chọn"
                >
                  <Dice5 className="h-3.5 w-3.5 text-amber-600" />
                  <span className="hidden sm:inline">Random kịch bản</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsBatchKolModalOpen(true)}
                  className="h-7 text-xs font-semibold border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg px-2 gap-1 shadow-2xs"
                  title="Gán KOL cho các video đã chọn"
                >
                  <Users2 className="h-3.5 w-3.5 text-indigo-600" />
                  <span className="hidden sm:inline">Gán KOL</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleBatchChangeVideoMode("balanced")}
                  className="h-7 text-xs font-semibold border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg px-2 gap-1 shadow-2xs"
                  title="Chuyển sang Tập trung SP (Làm + Nói kiểu 0:12) cho các video đã chọn"
                >
                  <span>⚖️</span>
                  <span className="hidden sm:inline">Tập trung SP</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleBatchChangeVideoMode("kol")}
                  className="h-7 text-xs font-semibold border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg px-2 gap-1 shadow-2xs"
                  title="Chuyển sang Góc toàn / KOL cho các video đã chọn"
                >
                  <span>🎬</span>
                  <span className="hidden sm:inline">Góc toàn</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleBatchChangeVideoMode("pov")}
                  className="h-7 text-xs font-semibold border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 rounded-lg px-2 gap-1 shadow-2xs"
                  title="Chuyển sang POV (Góc thứ 1) cho các video đã chọn"
                >
                  <span>🎥</span>
                  <span className="hidden sm:inline">POV (Góc 1)</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleOpenBatchSetting}
                  className="h-7 text-xs font-semibold border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 rounded-lg px-2 gap-1 shadow-2xs"
                  title="Gán bối cảnh địa điểm cho các video đã chọn"
                >
                  <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="hidden sm:inline">Gán bối cảnh</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleBatchDuplicateRows}
                  className="h-7 px-2 text-xs gap-1 font-semibold border-slate-200 bg-white text-slate-700 hover:bg-slate-50 rounded-lg shadow-2xs"
                  title="Nhân bản các video đã chọn"
                >
                  <Copy className="h-3 w-3" />
                  <span className="hidden sm:inline">Nhân bản</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleBatchDeleteRows}
                  className="h-7 px-2 text-xs gap-1 font-semibold border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg shadow-2xs"
                  title="Xoá các video đã chọn"
                >
                  <Trash2 className="h-3 w-3" />
                  <span className="hidden sm:inline">Xoá</span>
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Workspace Items: Empty State or Content */}
        {rowsLoadState === "loading" ? (
          <div role="status" aria-live="polite" className="bg-white border border-slate-200 rounded-2xl p-8 flex flex-col gap-4">
            <p className="text-sm font-medium text-slate-600">Đang tải sản phẩm đã lưu...</p>
            {[0, 1, 2].map(key => <div key={key} className="h-28 rounded-xl bg-slate-100 animate-pulse motion-reduce:animate-none" aria-hidden="true" />)}
          </div>
        ) : rowsLoadState === "error" ? (
          <div role="alert" className="bg-white border border-rose-200 rounded-2xl p-8 space-y-3">
            <p className="text-sm font-medium text-rose-700">Không tải được danh sách sản phẩm.</p>
            <p className="text-xs text-slate-600">{rowsLoadError}</p>
            <Button variant="outline" onClick={() => void loadBatchRows()}>Thử tải lại</Button>
          </div>
        ) : batchRows.length === 0 ? (
          <div className="bg-white border-2 border-dashed border-slate-200 rounded-2xl p-10 flex flex-col items-center justify-center text-center gap-3">
            <div className="h-14 w-14 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center shadow-xs">
              <ShopeeIcon className="h-8 w-8 fill-current" />
            </div>
            <div className="flex flex-col gap-1 max-w-sm">
              <h4 className="text-sm font-bold text-slate-900">
                Chưa có sản phẩm nào trong hàng đợi
              </h4>
              <p className="text-xs text-slate-500 leading-relaxed">
                Dán một hoặc nhiều link sản phẩm Shopee vào cột bên trái và bấm <b>Bóc Tách CDP</b> để bắt đầu tạo video tự động!
              </p>
            </div>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 flex flex-col items-center justify-center text-center gap-2">
            <Search className="h-8 w-8 text-slate-400" />
            <h4 className="text-xs font-bold text-slate-800">Không tìm thấy sản phẩm phù hợp</h4>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchQuery("")
                setActiveTabFilter("all")
              }}
              className="text-xs mt-2"
            >
              Xoá bộ lọc
            </Button>
          </div>
        ) : (
          /* =========================================================================
             SAAS STUDIO CARDS (Chế độ duy nhất trực quan, hiện đại)
             ========================================================================= */
          <div className="flex flex-col gap-2.5">
            {filteredRows.map((row) => (
              <StudioRowCard
                key={row.id}
                row={row}
                isChecked={selectedRowIds.includes(row.id)}
                accounts={accounts}
                selectedPreset={selectedPreset}
                crowdExtrasDefault={crowdExtras}
                mainKolCountDefault={mainKolCount}
                aiGenderMixDefault={aiGenderMix}
                kolImageById={kolImageById}
                nicheOptions={NICHE_OPTIONS}
                reviewPresets={REVIEW_PRESETS}
                onToggleSelect={onCardToggleSelect}
                onOpenImagePicker={onCardOpenImagePicker}
                onViewSpecs={onCardViewSpecs}
                onOpenKolPicker={onCardOpenKolPicker}
                onRowPresetChange={onCardPresetChange}
                onRowNicheChange={onCardNicheChange}
                onTogglePov={onCardTogglePov}
                onToggleVoiceover={onCardToggleVoiceover}
                onRowCrowdChange={onCardCrowdChange}
                onOpenSettingDialog={onCardOpenSetting}
                onRowAccountChange={onCardAccountChange}
                onRowRatioChange={onCardRatioChange}
                onRowDurationChange={onCardDurationChange}
                onStopTask={onCardStopTask}
                onOpenVideo={onCardOpenVideo}
                onRenderSingle={onCardRenderSingle}
                onOpenError={onCardOpenError}
                onDuplicateSingle={onCardDuplicateSingle}
                onDeleteSingle={onCardDeleteSingle}
              />
            ))}
          </div>
        )}
      </section>

      {errorToast && (
        <div
          key={`${errorToast.id}-${errorToast.nonce}`}
          role="alert"
          aria-live="assertive"
          className="fixed bottom-5 right-5 z-50 w-[min(420px,calc(100vw-2rem))] rounded-xl border border-rose-200 bg-white/95 backdrop-blur-md shadow-xl p-3.5 text-slate-800 animate-in fade-in slide-in-from-bottom-3"
        >
          <div className="flex items-start gap-2.5">
            <div className="h-7 w-7 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0 mt-0.5">
              <AlertCircle className="h-4 w-4 text-rose-600" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-rose-700 truncate">
                  {errorToast.row.title || "Chưa tạo được video"}
                </p>
                <button
                  type="button"
                  onClick={dismissErrorToast}
                  className="text-slate-400 hover:text-slate-700 p-0.5 rounded cursor-pointer shrink-0"
                  aria-label="Đóng thông báo lỗi"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-xs text-slate-700 mt-1 leading-relaxed max-h-36 overflow-y-auto whitespace-pre-wrap break-words">
                {errorToast.message}
              </p>
              {(errorToast.message.includes("ảnh") || errorToast.message.includes("sản phẩm")) && (
                <button
                  type="button"
                  onClick={() => {
                    const targetRow = errorToast.row
                    dismissErrorToast()
                    handleOpenImagePicker(targetRow)
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 hover:text-rose-900 underline cursor-pointer"
                >
                  Chọn lại ảnh
                </button>
              )}
            </div>
          </div>
          <div className="mt-2.5 h-0.5 w-full bg-rose-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-rose-500 rounded-full origin-left"
              style={{ animation: "muse-toast-countdown 3s linear forwards" }}
            />
          </div>
        </div>
      )}

      <Dialog open={recoveryItems.length > 0} onOpenChange={(open) => !open && !recoveryBusy && setRecoveryItems([])}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto" aria-describedby="recovery-description">
          <DialogHeader><DialogTitle>Kiểm tra lại sản phẩm đã chọn</DialogTitle></DialogHeader>
          <p id="recovery-description" className="text-sm text-slate-600">Bổ sung URL thread cho sản phẩm thiếu thông tin, hoặc bỏ chọn dòng đó. Tool chỉ theo dõi thread cũ.</p>
          {recoveryItems.map(item => (
            <div key={item.row.id} className="border border-slate-200 rounded-xl p-3 space-y-2">
              <label className="flex items-start gap-2 text-sm font-medium">
                <input type="checkbox" checked={recoveryIncluded.includes(item.row.id)} onChange={event => setRecoveryIncluded(prev => event.target.checked ? [...prev, item.row.id] : prev.filter(id => id !== item.row.id))} />
                {item.row.title}
              </label>
              <label htmlFor={`recovery-${item.row.id}`} className="text-xs text-slate-600">URL thread Muse</label>
              <Input id={`recovery-${item.row.id}`} value={item.thread} disabled={!recoveryIncluded.includes(item.row.id)} placeholder="https://muse.ai/thread/..."
                onChange={event => setRecoveryItems(prev => prev.map(other => other.row.id === item.row.id ? { ...other, thread: event.target.value } : other))} />
            </div>
          ))}
          {recoveryError && <p role="alert" className="text-sm text-rose-600">{recoveryError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecoveryItems([])}>Đóng</Button>
            <Button disabled={!recoveryIncluded.length || recoveryItems.some(item => recoveryIncluded.includes(item.row.id) && !item.thread.trim())} onClick={submitRecoveryItems}>Kiểm tra thread ({recoveryIncluded.length})</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!modalRow} onOpenChange={(open) => !open && setModalRow(null)}>
        <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col p-6 overflow-hidden">
          {(() => {
            const modalPov = modalRow ? (modalRow.povPercent !== undefined ? modalRow.povPercent : povPercent) === 100 : false
            const modalNoFace = modalPov || (modalRow?.mainKolCount ?? mainKolCount) === 0
            const modalKolCount = modalRow ? rowCharacterImages(modalRow, modalNoFace).length : 0
            const modalMaxProd = maxProductImagesForKol(modalKolCount)
            const overLimit = modalSelectedImages.length > modalMaxProd
            return (
          <>
          <DialogHeader className="pb-3 border-b border-slate-100 shrink-0">
            <div className="flex items-start justify-between pr-6 gap-3">
              <div>
                <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ImageIcon className="h-5 w-5 text-orange-600" />
                  <span>Bộ Sưu Tập Ảnh Sản Phẩm Shopee</span>
                </DialogTitle>
                <p className="text-xs text-slate-600 font-medium mt-1 line-clamp-1" title={modalRow?.title}>
                  {modalRow?.title}
                </p>
              </div>
              {modalRow?.price && (
                <Badge variant="outline" className="text-orange-600 font-bold border-orange-200 bg-orange-50/70 whitespace-nowrap">
                  {modalRow.price}
                </Badge>
              )}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500 mt-2.5 pt-2 border-t border-slate-100 gap-2 flex-wrap">
              <span>
                Tổng cộng: <strong className="text-slate-800">{modalRow?.images?.length || 0}</strong> ảnh tìm thấy
              </span>
              <span className={`font-semibold flex items-center gap-1.5 ${overLimit ? "text-rose-600" : "text-orange-600"}`}>
                <CheckCircle2 className={`h-3.5 w-3.5 ${overLimit ? "text-rose-600" : "text-orange-600"}`} />
                Đang chọn: <strong>{modalSelectedImages.length}</strong> / tối đa <strong>{modalMaxProd}</strong> ảnh SP
                {modalKolCount > 0 ? ` (+${modalKolCount} KOL = tối đa 8)` : " (giới hạn Muse 8 ảnh)"}
              </span>
            </div>
          </DialogHeader>

          {/* Scrollable Gallery */}
          <div className="flex-1 overflow-y-auto py-4 pr-1">
            {modalRow?.images && modalRow.images.length > 0 ? (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                {modalRow.images.map((img, idx) => {
                  const isPrimary = modalSelectedImage === img
                  const isChecked = modalSelectedImages.includes(img)
                  return (
                    <div
                      key={idx}
                      onClick={() => {
                        setModalSelectedImage(img)
                        if (!modalSelectedImages.includes(img)) {
                          const next = capProductImagesForLimit([...modalSelectedImages, img], img, modalKolCount)
                          setModalSelectedImages(next)
                        }
                      }}
                      className={`relative group rounded-xl overflow-hidden border-2 cursor-pointer transition-all aspect-square bg-slate-50 shadow-2xs ${
                        isPrimary
                          ? "border-orange-500 ring-2 ring-orange-500/20 shadow-sm"
                          : isChecked
                          ? "border-amber-400 bg-amber-50/20"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <img
                        src={img}
                        alt={`img-${idx}`}
                        className="h-full w-full object-cover transition-transform group-hover:scale-105"
                      />

                      {/* Primary Cover Badge */}
                      {isPrimary && (
                        <div className="absolute top-1.5 left-1.5 bg-orange-600 text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow">
                          Ảnh chính
                        </div>
                      )}

                      {/* Smart AI Picked Badge */}
                      {idx > 0 && idx <= 4 && (
                        <div className="absolute bottom-1.5 left-1.5 bg-indigo-600/90 backdrop-blur-xs text-white text-[8px] font-bold px-1.5 py-0.2 rounded shadow-2xs">
                          ✨ AI Đề Xuất
                        </div>
                      )}
                      {idx === 0 && (modalRow?.images?.length || 0) >= 4 && (
                        <div className="absolute bottom-1.5 left-1.5 bg-slate-900/80 backdrop-blur-xs text-slate-300 text-[8px] font-medium px-1.5 py-0.2 rounded shadow-2xs">
                          Ảnh bìa shop
                        </div>
                      )}

                      {/* Multi-select Checkbox */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (isChecked) {
                            if (modalSelectedImages.length > 1) {
                              const next = modalSelectedImages.filter((x) => x !== img)
                              setModalSelectedImages(next)
                              if (isPrimary) {
                                setModalSelectedImage(next[0])
                              }
                            }
                          } else {
                            if (modalSelectedImages.length >= modalMaxProd) {
                              setStatusMessage(`Muse chỉ nhận tối đa 8 ảnh tham chiếu (${modalMaxProd} ảnh SP${modalKolCount > 0 ? ` + ${modalKolCount} KOL` : ""}).`)
                              return
                            }
                            setModalSelectedImages([...modalSelectedImages, img])
                          }
                        }}
                        className={`absolute top-1.5 right-1.5 h-5 w-5 rounded-md flex items-center justify-center border transition ${
                          isChecked
                            ? "bg-orange-600 border-orange-600 text-white shadow"
                            : "bg-white/80 border-slate-300 text-transparent hover:border-orange-500"
                        }`}
                        title={isChecked ? "Bỏ chọn ảnh này" : "Tích chọn ảnh này"}
                      >
                        <Check className="h-3 w-3 stroke-[3]" />
                      </button>

                      {/* Quick Zoom Button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setZoomPreviewImage(img)
                        }}
                        className="absolute bottom-1.5 left-1.5 h-6 w-6 rounded-md bg-black/50 hover:bg-black/70 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                        title="Phóng to ảnh"
                      >
                        <Maximize2 className="h-3 w-3" />
                      </button>

                      {/* Index overlay */}
                      <div className="absolute bottom-1.5 right-1.5 bg-black/60 text-white text-[9px] font-mono px-1 py-0.2 rounded">
                        #{idx + 1}
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="text-center py-12 text-slate-400 text-xs">
                Không tìm thấy ảnh sản phẩm nào cho dòng này
              </div>
            )}
          </div>

          {/* Footer */}
          <DialogFooter className="pt-3 border-t border-slate-100 flex items-center justify-between sm:justify-between w-full shrink-0">
            <div className="text-[11px] text-slate-500">
              💡 Bấm vào ảnh để đặt làm <strong className="text-orange-600">Ảnh chính</strong>, tích dấu kiểm để chọn thêm ảnh.
            </div>
            <div className="flex items-center gap-2">
              {overLimit && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setModalSelectedImages(
                      capProductImagesForLimit(modalSelectedImages, modalSelectedImage, modalKolCount)
                    )
                  }
                  className="h-8 text-xs font-semibold border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100"
                >
                  Cắt còn {modalMaxProd} ảnh
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setModalRow(null)}
                className="h-8 text-xs font-semibold"
              >
                Đóng
              </Button>
              <Button
                size="sm"
                onClick={handleSaveModalSelection}
                className="h-8 text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white shadow-sm"
              >
                Lưu & Áp Dụng
              </Button>
            </div>
          </DialogFooter>
          </>
            )
          })()}
        </DialogContent>
      </Dialog>

      {/* MODAL: ZOOM PREVIEW IMAGE */}
      <Dialog open={!!zoomPreviewImage} onOpenChange={(open) => !open && setZoomPreviewImage(null)}>
        <DialogContent className="max-w-3xl p-4 flex flex-col items-center justify-center bg-black/95 border-none">
          {zoomPreviewImage && (
            <img
              src={zoomPreviewImage}
              alt="Zoom Preview"
              className="max-h-[80vh] w-auto rounded-lg object-contain"
            />
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setZoomPreviewImage(null)}
            className="mt-2 text-white hover:bg-white/20 text-xs"
          >
            Đóng xem ảnh
          </Button>
        </DialogContent>
      </Dialog>

      {/* DIALOG: KOL PICKER FOR SPECIFIC ROW (Supports 1, 2, or 3 KOLs) */}
      <Dialog open={!!kolPickerRow} onOpenChange={(open) => !open && setKolPickerRow(null)}>
        <DialogContent className="max-w-md p-5 bg-white rounded-2xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-indigo-600" />
                <span>Chọn KOL Cho Video (Tối đa 3 KOL)</span>
              </div>
              <span className="text-xs font-semibold text-indigo-600">
                {(kolPickerRow?.kolImages?.length || (kolPickerRow?.modelImage ? 1 : 0))} đã chọn
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="mt-1 text-xs text-slate-500 line-clamp-1" title={kolPickerRow?.title}>
            {kolPickerRow?.title}
          </div>

          <div className="mt-4">
            <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-2">
              Thư viện KOL có sẵn ({kolList.length}) — Click để chọn 1, 2 hoặc 3 người:
            </div>
            {kolList.length > 0 ? (
              <div className="grid grid-cols-4 gap-2.5 max-h-56 overflow-y-auto p-1 scrollbar-thin">
                {kolList.map((kol) => {
                  const compactUrl = kolImageUrl(kol.id)
                  const currentKols = kolPickerRow?.kolImages || (kolPickerRow?.modelImage ? [kolPickerRow.modelImage] : [])
                  const isSelected = currentKols.includes(compactUrl) || currentKols.includes(kol.image)
                  const selIdx = currentKols.findIndex((u) => u === compactUrl || u === kol.image)
                  return (
                    <div
                      key={kol.id}
                      onClick={async () => {
                        if (!kolPickerRow) return
                        let nextImgs: string[]
                        let nextNames: string[]
                        const curImgs = kolPickerRow.kolImages || (kolPickerRow.modelImage ? [kolPickerRow.modelImage] : [])
                        const curNames = kolPickerRow.kolNames || (kolPickerRow.kolName ? [kolPickerRow.kolName] : [])
                        if (curImgs.includes(compactUrl) || curImgs.includes(kol.image)) {
                          nextImgs = curImgs.filter((img) => img !== compactUrl && img !== kol.image)
                          nextNames = curNames.filter((_, i) => curImgs[i] !== compactUrl && curImgs[i] !== kol.image)
                        } else {
                          if (curImgs.length >= 3) {
                            setStatusMessage("Tối đa 3 KOL trong 1 video")
                            return
                          }
                          nextImgs = [...curImgs, compactUrl]
                          nextNames = [...curNames, kol.name]
                        }
                        const updated = batchRows.map((r) =>
                          r.id === kolPickerRow.id
                            ? {
                                ...r,
                                characterMode: nextImgs.length ? "reference" as const : "generated" as const, creativePlan: undefined,
                                modelImage: nextImgs[0] || "",
                                kolImage: nextImgs[0] || "",
                                kolName: nextNames.join(", "),
                                kolImages: nextImgs,
                                characterImages: [], voiceSample: nextImgs.length ? r.voiceSample : undefined,
                                kolNames: nextNames,
                              }
                            : r
                        )
                        setBatchRows(updated)
                        scheduleSaveBatchRows(updated)
                        setKolPickerRow({
                          ...kolPickerRow,
                          characterMode: nextImgs.length ? "reference" : "generated", creativePlan: undefined,
                          modelImage: nextImgs[0] || "",
                          kolImage: nextImgs[0] || "",
                          kolName: nextNames.join(", "),
                          kolImages: nextImgs,
                          kolNames: nextNames,
                        })
                      }}
                      className={`group relative rounded-xl overflow-hidden border-2 cursor-pointer transition aspect-square ${
                        isSelected
                          ? "border-indigo-600 ring-2 ring-indigo-500/40 shadow-sm"
                          : "border-slate-200 hover:border-indigo-400"
                      }`}
                      title={`${kol.name} (Click để thêm / bỏ)`}
                    >
                      <img src={kol.image} alt={kol.name} className="h-full w-full object-cover" />
                      <div className="absolute inset-x-0 bottom-0 bg-slate-900/75 text-white text-[9px] py-0.5 text-center truncate px-1 font-medium">
                        {kol.name}
                      </div>
                      {isSelected && (
                        <div className="absolute top-1 right-1 bg-indigo-600 text-white rounded-md px-1 py-0.2 text-[8px] font-black shadow">
                          {currentKols.length > 1 ? `KOL ${selIdx + 1}` : "✓"}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="p-4 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                Chưa có ảnh KOL nào trong thư viện.
              </div>
            )}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                if (!kolPickerRow) return
                const updated = batchRows.map((r) =>
                  r.id === kolPickerRow.id
                    ? generatedCharacters(r) as BatchRow
                    : r
                )
                setBatchRows(updated)
                await api.saveBatchRows(updated)
                setKolPickerRow(null)
                setStatusMessage("Đã chọn Nhân vật AI; vẫn giữ KOL Review.")
              }}
              className="text-xs text-rose-600 hover:bg-rose-50 border-rose-200 h-8"
            >
              Dùng Nhân vật AI
            </Button>
            <div className="flex items-center gap-2">
              <label className="h-8 px-3 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition">
                <Plus className="h-3.5 w-3.5" />
                <span>Tải ảnh mới</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleModelUpload(e)
                  }}
                />
              </label>
              <Button
                size="sm"
                onClick={() => setKolPickerRow(null)}
                className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white h-8 px-4 font-bold"
              >
                Xong
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* MODAL: VIEW FULL TECHNICAL SPECS & SHOPEE DESCRIPTION */}
      <Dialog open={!!viewSpecsRow} onOpenChange={(open) => !open && setViewSpecsRow(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-6 overflow-hidden">
          <DialogHeader className="pb-3 border-b border-slate-100 shrink-0">
            <div className="flex items-start justify-between pr-6 gap-3">
              <div>
                <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <SlidersHorizontal className="h-5 w-5 text-indigo-600" />
                  <span>Thông Số Kỹ Thuật & Mô Tả Sản Phẩm</span>
                </DialogTitle>
                <p className="text-xs text-slate-600 font-medium mt-1 line-clamp-1" title={viewSpecsRow?.title}>
                  {viewSpecsRow?.title}
                </p>
              </div>
              {viewSpecsRow?.price && (
                <Badge variant="outline" className="text-orange-600 font-bold border-orange-200 bg-orange-50/70 whitespace-nowrap">
                  {viewSpecsRow.price}
                </Badge>
              )}
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto py-3 space-y-4 pr-1">
            {/* Technical specs table */}
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider mb-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-600" />
                <span>Bảng Thông Số Kỹ Thuật ({viewSpecsRow?.attributes?.length || 0} thông số):</span>
              </div>
              {viewSpecsRow?.attributes && viewSpecsRow.attributes.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
                  {viewSpecsRow.attributes.map((attr, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col bg-white p-2 rounded-lg border border-slate-200/90 shadow-2xs"
                    >
                      <span className="text-[10px] font-semibold text-slate-500">{attr.name}</span>
                      <span className="text-xs font-bold text-slate-800 mt-0.5">{attr.value}</span>
                    </div>
                  ))}
                </div>
              ) : viewSpecsRow?.specs_text ? (
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs text-slate-700 whitespace-pre-line font-mono">
                  {viewSpecsRow.specs_text}
                </div>
              ) : (
                <div className="text-center py-4 text-xs text-slate-400 italic bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  Chưa có thông số kỹ thuật chi tiết
                </div>
              )}
            </div>

            {/* Shopee Description */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                  <FileText className="h-3.5 w-3.5 text-amber-600" />
                  <span>Mô Tả Sản Phẩm Shopee:</span>
                </div>
                {viewSpecsRow?.description && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (viewSpecsRow?.description) {
                        navigator.clipboard.writeText(viewSpecsRow.description)
                        setStatusMessage("Đã sao chép mô tả sản phẩm vào clipboard!")
                      }
                    }}
                    className="h-6 text-[10px] font-semibold text-slate-600 hover:text-slate-900 gap-1"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Sao chép mô tả</span>
                  </Button>
                )}
              </div>
              {viewSpecsRow?.description ? (
                <div className="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200 leading-relaxed whitespace-pre-line font-normal max-h-64 overflow-y-auto">
                  {viewSpecsRow.description}
                </div>
              ) : (
                <div className="text-center py-4 text-xs text-slate-400 italic bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  Chưa có mô tả chi tiết sản phẩm
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="pt-3 border-t border-slate-100 flex items-center justify-end shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setViewSpecsRow(null)}
              className="text-xs font-semibold h-8"
            >
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL: DIRECT VIDEO PLAYER PER ROW */}
      <Dialog open={!!previewVideo} onOpenChange={(open) => !open && setPreviewVideo(null)}>
        <DialogContent className="max-w-3xl p-5 flex flex-col gap-3 bg-white rounded-2xl shadow-xl">
          <DialogHeader className="pb-2 border-b border-slate-100">
            <div className="flex items-start justify-between pr-6 gap-3">
              <div>
                <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Film className="h-5 w-5 text-emerald-600" />
                  <span>Xem Trực Tiếp Video AI Hoàn Thành</span>
                </DialogTitle>
                <p className="text-xs text-slate-600 font-medium mt-1 line-clamp-1" title={previewVideo?.title}>
                  {previewVideo?.title}
                </p>
              </div>
              {previewVideo?.size && (
                <Badge variant="outline" className="text-emerald-700 font-mono text-xs border-emerald-200 bg-emerald-50">
                  {(previewVideo.size / (1024 * 1024)).toFixed(1)} MB
                </Badge>
              )}
            </div>
          </DialogHeader>

          {previewVideo?.url && (
            <div className="relative aspect-[9/16] max-h-[65vh] w-auto mx-auto rounded-xl overflow-hidden bg-black flex items-center justify-center shadow-lg border border-slate-800">
              <video
                src={previewVideo.url}
                controls
                autoPlay
                className="h-full w-full object-contain"
              />
            </div>
          )}

          <DialogFooter className="pt-2 border-t border-slate-100 flex items-center justify-between w-full">
            <div className="flex items-center gap-2">
              {previewVideo?.filename && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    try {
                      await api.revealInFinder(previewVideo.filename!)
                      setStatusMessage("Đã mở và đánh dấu file video trong Finder!")
                    } catch (e: any) {
                      setStatusMessage(`Lỗi mở Finder: ${e.message || e}`)
                    }
                  }}
                  className="h-8 text-xs font-semibold gap-1.5 text-amber-800 border-amber-300/80 bg-amber-50/50 hover:bg-amber-100 cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-amber-600" />
                  <span>Hiện Trong Finder</span>
                </Button>
              )}
              {previewVideo?.filename && (
                <Button
                  size="sm"
                  onClick={async () => {
                    try {
                      const res = await api.saveSingleMediaFile(previewVideo.filename!)
                      if (res.saved && res.path) {
                        setStatusMessage(`Đã lưu video thành công vào: ${res.path.split("/").pop()}`)
                      }
                    } catch (e: any) {
                      setStatusMessage(`Lỗi lưu video: ${e.message || e}`)
                    }
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Chọn Thư Mục Lưu...</span>
                </Button>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPreviewVideo(null)}
              className="text-xs font-semibold h-8 cursor-pointer"
            >
              Đóng (ESC)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG: BATCH KOL PICKER WITH RANDOM KOL BUTTON */}
      <Dialog open={isBatchKolModalOpen} onOpenChange={setIsBatchKolModalOpen}>
        <DialogContent className="max-w-xl p-5 bg-white rounded-2xl shadow-xl">
          <DialogHeader className="pb-2.5 border-b border-slate-100">
            <div className="flex items-center justify-between pr-4">
              <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Users2 className="h-4 w-4 text-indigo-600" />
                <span>Kho Thư Viện KOL ({kolList.length} nhân vật)</span>
              </DialogTitle>
              <Badge variant="outline" className="text-indigo-700 bg-indigo-50 border-indigo-200 text-[10px]">
                Đang chọn {selectedRowIds.length} video
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Bấm vào ảnh bất kỳ để gán cho các video đã chọn, hoặc bấm <b>Random KOL</b> để tự động xoay vòng.
            </p>
          </DialogHeader>

          {/* Quick Action Buttons in Modal Header */}
          <div className="flex items-center justify-between gap-2 pt-1 pb-1">
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleBatchRandomKol}
                disabled={kolList.length === 0}
                className="h-8 px-3 text-xs font-bold text-indigo-700 bg-indigo-50 border-indigo-200 hover:bg-indigo-100 rounded-lg gap-1.5 shadow-2xs"
                title="Tự động xoay vòng phân bổ các KOL trong thư viện cho các video đã chọn"
              >
                <Dice5 className="h-3.5 w-3.5 text-indigo-600" />
                <span>🎲 Random KOL (Xoay vòng)</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={handleBatchClearKol}
                className="h-8 px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 border-rose-200 rounded-lg gap-1"
                title="Xoá KOL khỏi các video đã chọn"
              >
                <Trash2 className="h-3 w-3" />
                <span>Nhân vật AI</span>
              </Button>
            </div>

            <label className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition shadow-2xs">
              <Plus className="h-3.5 w-3.5 text-slate-500" />
              <span>Thêm ảnh KOL</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => handleModelUpload(e)}
              />
            </label>
          </div>

          {/* KOL Grid */}
          <div className="mt-2">
            {kolList.length > 0 ? (
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-3 max-h-72 overflow-y-auto p-1.5 scrollbar-thin">
                {kolList.map((kol) => (
                  <div
                    key={kol.id}
                    onClick={() => handleBatchAssignSpecificKol(kol)}
                    className="group relative rounded-xl overflow-hidden border-2 border-slate-200 hover:border-indigo-500 hover:ring-2 hover:ring-indigo-500/30 cursor-pointer transition aspect-square shadow-2xs"
                    title={`Click để gán ${kol.name} cho tất cả video đã chọn`}
                  >
                    <img src={kol.image} alt={kol.name} className="h-full w-full object-cover group-hover:scale-105 transition-transform" />
                    <div className="absolute inset-x-0 bottom-0 bg-slate-900/80 text-white text-[9px] py-0.5 text-center truncate px-1 font-medium">
                      {kol.name}
                    </div>
                    <div className="absolute inset-0 bg-indigo-600/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold">
                      Chọn
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                Chưa có ảnh KOL nào trong thư viện. Bấm <b>+ Thêm ảnh KOL</b> để tải lên.
              </div>
            )}
          </div>

          <DialogFooter className="pt-3 border-t border-slate-100 flex items-center justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsBatchKolModalOpen(false)}
              className="text-xs font-semibold h-8"
            >
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* =========================================================================
          DIALOG: SETTING / LOCATION CUSTOMIZATION MODAL (Single Row)
          ========================================================================= */}
      <Dialog open={!!settingPickerRow} onOpenChange={(open) => !open && setSettingPickerRow(null)}>
        <DialogContent className="max-w-xl p-5 bg-white rounded-2xl shadow-xl">
          <DialogHeader className="pb-2.5 border-b border-slate-100">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <MapPin className="h-4 w-4 text-emerald-600" />
                <span>Tuỳ chỉnh Bối Cảnh Video</span>
              </DialogTitle>
            </div>
            {settingPickerRow && (
              <p className="text-xs text-slate-500 mt-1 line-clamp-1">
                Sản phẩm: <span className="font-semibold text-slate-800">{settingPickerRow.title}</span>
              </p>
            )}
          </DialogHeader>

          <div className="py-3 flex flex-col gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Địa điểm / Bối cảnh mong muốn:
              </label>
              <Textarea
                value={customSettingInput}
                onChange={(e) => setCustomSettingInput(e.target.value)}
                placeholder="Ví dụ: Phòng khách chung cư hiện đại đón nắng ban mai, có sofa xám; hoặc: Gara sửa xe chuyên nghiệp đầy đủ đồ nghề; hoặc: Đường phố đô thị sầm uất..."
                className="text-xs min-h-[85px] rounded-xl border-slate-300 focus:border-emerald-500 focus:ring-emerald-500 resize-none"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                💡 <em>Để trống để tự động áp dụng bối cảnh thông minh theo ngành hàng của sản phẩm.</em>
              </p>
            </div>

            {/* Quick Suggestion Chips */}
            <SettingSuggestionGrid onSelect={setCustomSettingInput} />

            {/* Apply to all selected checkbox */}
            {selectedRowIds.length > 1 && settingPickerRow && selectedRowIds.includes(settingPickerRow.id) && (
              <label className="flex items-center gap-2 pt-1 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applySettingToAllSelected}
                  onChange={(e) => setApplySettingToAllSelected(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 h-3.5 w-3.5"
                />
                <span>Áp dụng bối cảnh này cho cả <strong>{selectedRowIds.length} video</strong> đang chọn</span>
              </label>
            )}
          </div>

          <DialogFooter className="pt-3 border-t border-slate-100 flex items-center justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetSetting}
              className="text-xs text-slate-500 hover:text-slate-800 h-8 cursor-pointer"
            >
              Đặt về Tự động (Mặc định)
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSettingPickerRow(null)}
                className="text-xs font-semibold h-8 cursor-pointer"
              >
                Huỷ
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSaveSetting}
                className="text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white h-8 rounded-lg px-3 shadow-2xs cursor-pointer"
              >
                Lưu bối cảnh
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* =========================================================================
          DIALOG: BATCH SETTING / LOCATION MODAL (Multiple Rows)
          ========================================================================= */}
      <Dialog open={isBatchSettingModalOpen} onOpenChange={setIsBatchSettingModalOpen}>
        <DialogContent className="max-w-xl p-5 bg-white rounded-2xl shadow-xl">
          <DialogHeader className="pb-2.5 border-b border-slate-100">
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <MapPin className="h-4 w-4 text-emerald-600" />
              <span>Gán Bối Cảnh Cho {selectedRowIds.length} Video Đã Chọn</span>
            </DialogTitle>
          </DialogHeader>

          <div className="py-3 flex flex-col gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Địa điểm / Bối cảnh mong muốn:
              </label>
              <Textarea
                value={customSettingInput}
                onChange={(e) => setCustomSettingInput(e.target.value)}
                placeholder="Ví dụ: Phòng khách chung cư hiện đại đón nắng ban mai; hoặc để trống để tự động..."
                className="text-xs min-h-[85px] rounded-xl border-slate-300 focus:border-emerald-500 focus:ring-emerald-500 resize-none"
              />
            </div>

            {/* Quick Suggestion Chips */}
            <SettingSuggestionGrid onSelect={setCustomSettingInput} />
          </div>

          <DialogFooter className="pt-3 border-t border-slate-100 flex items-center justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setCustomSettingInput("")
                handleSaveBatchSetting()
              }}
              className="text-xs text-slate-500 hover:text-slate-800 h-8 cursor-pointer"
            >
              Đặt tất cả về Tự động
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsBatchSettingModalOpen(false)}
                className="text-xs font-semibold h-8 cursor-pointer"
              >
                Huỷ
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSaveBatchSetting}
                className="text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white h-8 rounded-lg px-3 shadow-2xs cursor-pointer"
              >
                Áp dụng cho {selectedRowIds.length} video
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
