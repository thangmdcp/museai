/**
 * Muse Studio Mac - Unified API Client & Tauri Bridge
 */
import { createLibraryResource, reconcileMediaItems } from "./library-session"

declare global {
  interface Window {
    __TAURI__?: {
      core: {
        invoke: <T = any>(cmd: string, args?: Record<string, any>) => Promise<T>
      }
      event?: {
        listen: (event: string, handler: (event: any) => void) => Promise<() => void>
      }
    }
  }
}

const BASE_URL = typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:18638"

export interface QuotaWindow {
  label?: string | null
  used_percent?: number | null
  used_text?: string | null
  remaining_percent?: number | null
  reset_text?: string | null
  limit_reached?: boolean
}

export interface AccountQuota {
  plan?: string | null
  used_percent?: string | null
  five_hour?: QuotaWindow | null
  weekly?: QuotaWindow | null
  limit_reached?: boolean
  summary?: string | null
  source?: string | null
  checked_at?: number
}

export interface Account {
  id: string
  name: string
  email?: string
  status: string
  proxy?: string
  proxy_id?: string
  proxy_label?: string
  cookie_count?: number
  cookie_expires?: number
  last_used?: number
  created_at?: number
  daily_count?: number
  total_count?: number
  network_mode?: "proxy" | "urban"
  busy?: boolean
  last_error?: string
  quota?: AccountQuota
}

export interface ChromeStatus {
  showChromeWindow: boolean
  runningCount: number
  browsers: Array<{ account_id: string; visible: boolean | null; manual_hold: boolean; urban: boolean }>
}
export interface ChromeIp { ip: string; country_code: string; country_name?: string; checked_at: number; source: string }

export interface ProxyItem {
  id: string
  raw: string
  protocol: string
  host: string
  port: number
  username?: string
  password?: string
  assigned_account_id?: string
  status?: string
  label?: string
  ip?: string
  country?: string
  country_code?: string
  city?: string
  latency_ms?: number
  last_error?: string
}

export interface KolItem {
  id: string
  name: string
  image: string
  created_at: number
  voiceSample?: string
  voicePreset?: string
}

export interface KolLibrary { kols: KolItem[]; active_id: string }

export interface Task {
  id: string
  mode: string
  status: "needs_review" | "queued" | "running" | "recovering" | "succeeded" | "interrupted" | "cancelled" | "completed" | "failed" | "canceled"
  prompt: string
  progress?: number
  progress_indeterminate?: boolean
  progress_text?: string
  stage?: string
  thread_url?: string
  controlled_workflow?: boolean
  quality?: QualityReport
  draft?: { url?: string; filename?: string; duration?: number }
  creative_workflow?: boolean
  prepared_plan?: CreativePlan
  internal_parent?: string
  row_id?: string
  submission?: string
  media_url?: string
  thumbnail_url?: string
  error?: string
  created_at: number
  monitoring_started_at?: number
  render_started_at?: number
  last_submission_at?: number
  finished_at?: number
  duration_ms?: number
  metrics?: {
    provider_wait_ms?: number
    queue_ms?: number
  }
  completed_at?: number
  product_name?: string
  aspect_ratio?: string
  account_id?: string
}

export interface QualityReport {
  status: "pending" | "passed" | "needs_review"; source?: "automatic" | "manual"; structuralPassed?: boolean; issues?: string[]
  checks?: Array<{segment: number; startSeconds?: number; durationSeconds?: number; roleId: string; kind: string; attempt: number; attemptsTried?: number; status: string; issues?: string[]; expectedText?: string; transcript?: {text?: string}; speech?: {coverage?: number}; faces?: {multipleFaces?: number}}>
}

export interface MediaItem {
  name: string
  url: string
  thumbnail_url?: string
  size: number
  modified: number
  created_at?: number
  type: "video" | "image"
  task_id?: string
  product_title?: string
}

export type CharacterMode = "reference" | "generated"

export type AiGenderMix = "auto" | "male" | "female" | "mixed"

export interface CreativeInput {
  characterMode?: CharacterMode
  mainKolCount?: number
  aiGenderMix?: AiGenderMix
  title: string; presetId: string; duration: string; aspectRatio: string; resolution: string; language: string
  niche?: string; customSetting?: string; bgmGenre?: string; duckVolume?: number; adReady?: boolean; variationSeed?: string; previousPresetId?: string; referenceCast: number; pov: boolean; voiceover: boolean
  cameraFocus?: "pov" | "balanced" | "kol"; povPercent?: number
  productImages?: string[]; characterImages?: string[]; characterLabels?: string[]; accountId?: string; existingPlan?: CreativePlan
  density: "auto" | "custom"; supportingCast?: number; backgroundExtras?: number; productCopies?: number
  sourceScriptText?: string
  hookVariant?: number; notes?: string; description?: string; attributes?: Array<{ name: string; value: string }>
  edits?: { hook?: string; demo?: string; mainLine?: string; supportingLine?: string; cta?: string }
}
export interface CreativeBrief {
  version: 1; product: { title: string; description: string; facts: Array<{ name: string; value: string }>; images: number }
  characterMode: CharacterMode; referenceCast: number; supportingCast: number; backgroundExtras: number; productCopies: number
  pov: boolean; voiceover: boolean; duration: number; aspectRatio: string; resolution: string; language: string
  presetId: string; presetName: string; direction: string; scene: string; sourceSetting: string; density: "auto" | "custom"; notes: string
  cast?: Array<{ id: string; character: string; voice: string }>
  identity?: { mode: "cast_anchor" | "pov"; anchorImages: number; source: "reference" | "generated"; reuse: string }
  speech?: { enabled: boolean; framing: "single_speaker" | "offscreen"; paceWhenLong: number[]; maxPace: number; instruction: string }
  ending?: { speaker: string; mode: "spoken" | "visual"; goal: string; reserveSeconds?: number; startBySeconds?: number; tailHoldSeconds?: number }
  pronunciationGuide: Array<{ text: string; spoken: string }>
}
export interface CreativePlan {
  characterMode?: CharacterMode; dramaStyle?: string
  dialogueCues?: Array<{ kind: string; roleId: string; start: number; end: number; text: string; spokenText?: string }>
  source?: string; inputFingerprint?: string; contextFingerprint?: string; analysis?: { productType?: string; niche?: string; benefit?: string; uncertainties?: string[]; visualObservations?: string[] }; hooks?: string[]
  productLock?: { name: string; variantLabel?: string; anchorImageId: string; imageIds: string[]; imageHashes: string[]; appearance: string; omittedClaims: string[] }
  version: number; presetId: string; presetName: string; title: string; scene: string; sourceSetting: string; sourceNiche: string
  density: "auto" | "custom"; referenceCast: number; supportingCast: number; backgroundExtras: number; productCopies: number
  pov: boolean; voiceover: boolean; duration: number; aspectRatio: string; resolution: string; language: string
  hookVariant: number; hook: string; demo: string; mainLine: string; supportingLine: string; cta: string
  notes: string; facts: string[]; narration: string; prompt: string
  beats: Array<{ start: number; end: number; action: string }>
  roles: Array<{ id: string; kind: string; referenceIndex?: number; action: string; appearance?: string; wardrobe?: string; voice?: string }>
}

export interface BatchRow {
  characterMode?: CharacterMode
  id: string
  shopeeUrl: string
  title: string
  price?: string
  images: string[]
  selectedImage?: string
  selectedImages?: string[]
  modelImage?: string
  kolId?: string
  kolName?: string
  kolImage?: string
  kolImages?: string[]
  kolNames?: string[]
  characterImages?: string[]
  presetId?: string
  prompt: string
  reviewStyle: string
  aspectRatio: string
  duration: string
  resolution: string
  language?: string
  voiceover?: boolean
  voiceEngine?: "f5" | "edge" | "none"
  voicePreset?: string
  duckVolume?: number
  voiceSample?: string
  scriptText?: string
  niche?: string
  nicheManual?: boolean
  customSetting?: string
  mainKolCount?: number
  aiGenderMix?: AiGenderMix
  cameraFocus?: "pov" | "balanced" | "kol"
  povPercent?: number
  crowdExtras?: number
  bgmGenre?: string
  adReady?: boolean
  creativePlan?: CreativePlan
  creativeBrief?: CreativeBrief
  creativeOriginalSettings?: { presetId?: string; duration: string; voiceover?: boolean; crowdExtras?: number }
  creativeWorkflow?: "muse_direct" | "muse_controlled"
  status: "needs_review" | "idle" | "ready" | "crawling" | "queued" | "rendering" | "done" | "error"
  errorMsg?: string
  renderStartedAt?: number
  renderDurationSec?: number
  enabled: boolean
  description?: string
  attributes?: Array<{ name: string; value: string }>
  specs_text?: string
  affiliateLink?: string
  commissionRate?: number
  estimatedCommission?: number
  salesCount?: number
  accountId?: string
  accountName?: string
  taskId?: string
  progress?: number
  progress_text?: string
  progress_indeterminate?: boolean
  thread_url?: string
  submission?: string
  videoUrl?: string
}

export interface AffiliateProductNode {
  itemId: number
  shopId: number
  productName: string
  productUrl: string
  offerLink: string
  imageUrl: string
  priceMin: number
  priceMax: number
  priceDiscountRate: number
  commissionRatePct: number
  sellerCommissionRatePct: number
  shopeeCommissionRatePct: number
  commissionAmount: number
  sales: number
  ratingStar: number
  shopName: string
  shopType: number[]
  productCatIds: number[]
  periodStartTime?: number | null
  periodEndTime?: number | null
}

export interface AffiliateSearchParams {
  appId?: string
  secret?: string
  keyword?: string
  sortType?: number
  listType?: number
  productCatId?: number
  shopId?: number
  itemId?: number
  isAMSOffer?: boolean
  isKeySeller?: boolean
  page?: number
  limit?: number
  scrollId?: string
}

export interface AffiliateSearchResponse {
  ok: boolean
  nodes: AffiliateProductNode[]
  pageInfo: {
    page: number
    limit: number
    hasNextPage: boolean
    scrollId?: string
  }
  meta?: {
    rawCount?: number
    relaxed?: boolean
    relaxedReason?: string
  }
}

export interface AffiliateTestResponse {
  ok: boolean
  connected: boolean
  sampleCount?: number
  message: string
}

export interface AffiliateShopNode {
  shopId: number
  shopName: string
  commissionRatePct: number
  sellerCommCoveRatioPct?: number
  ratingStar: number
  shopType: number[]
  imageUrl: string
  originalLink: string
  offerLink: string
  remainingBudget?: number | null
  periodStartTime?: number | null
  periodEndTime?: number | null
}

export interface AffiliateShopSearchParams {
  appId?: string
  secret?: string
  keyword?: string
  shopId?: number
  shopType?: number[]
  isKeySeller?: boolean
  sortType?: number
  page?: number
  limit?: number
  scrollId?: string
}

export interface AffiliateShopSearchResponse {
  ok: boolean
  nodes: AffiliateShopNode[]
  pageInfo: {
    page: number
    limit: number
    hasNextPage: boolean
    scrollId?: string
  }
}

export interface AffiliateResolveResponse {
  ok: boolean
  kind: "product" | "shop" | "shop_username" | "keyword" | "unknown"
  keyword?: string
  shopId?: number | null
  itemId?: number | null
  username?: string
  shopName?: string
  resolvedUrl?: string
  wafBlocked?: boolean
  shopCandidates?: AffiliateShopNode[]
  source?: string
}

export interface VoicePreset {
  id: string
  name: string
  gender: "female" | "male"
  description: string
  engine_default: "f5" | "edge"
}

export interface SystemStatus {
  ok: boolean
  base_url: string
  api_key: string
  chrome_alive: boolean
  chrome_installed: boolean
  active_tasks: number
  running_tasks: any[]
  max_concurrency: number
  settings: Record<string, any>
  stats: {
    total_tasks: number
    completed_tasks: number
    failed_tasks: number
    active_accounts: number
  }
}

// Low-level API call dispatcher
export async function apiRequest<T = any>(
  method: string,
  path: string,
  body?: Record<string, any>
): Promise<T> {
  // Check if Tauri is present
  if (typeof window !== "undefined" && window.__TAURI__?.core) {
    return window.__TAURI__.core.invoke<T>("api_request", {
      method, path, body: body || {},
    })
  }

  // Fallback to fetch
  const url = path.startsWith("http") ? path : `${BASE_URL}${path}`
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  }

  const res = await fetch(url, {
    method,
    headers,
    body: method !== "GET" && body ? JSON.stringify(body) : undefined,
  })

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}))
    throw new Error(errorData.error?.message || `HTTP error ${res.status}`)
  }

  return res.json()
}

export const kolLibrarySession = createLibraryResource<KolLibrary>(async () => {
  const res = await apiRequest<KolLibrary>("GET", "/admin/kol-library")
  if (!Array.isArray(res?.kols)) throw new Error("Không đọc được thư viện KOL")
  return res
})

export const chromeSession = createLibraryResource<ChromeStatus>(() => apiRequest("GET", "/admin/chrome/status"))

const renewMediaNames = new Set<string>()
export const mediaLibrarySession = createLibraryResource<MediaItem[]>(async () => {
  const res = await apiRequest<{ media: MediaItem[] }>("GET", "/admin/media")
  if (!Array.isArray(res?.media)) throw new Error("Không đọc được kho video")
  return res.media
}, (previous, next) => {
  const merged = reconcileMediaItems(previous, next, Date.now() / 1000, renewMediaNames)
  renewMediaNames.clear()
  return merged
})

// High-level API methods
export const api = {
  // Status & Settings
  getStatus: () => apiRequest<SystemStatus>("GET", "/admin/status"),
  getSettings: () => apiRequest<{ settings: any }>("GET", "/admin/settings"),
  updateSettings: (settings: any) => apiRequest("POST", "/admin/settings", settings),

  // Accounts
  getAccounts: async () => {
    const res = await apiRequest<{ accounts: Account[] }>("GET", "/admin/accounts")
    return res.accounts || []
  },
  addAccount: (data: { name: string; cookies: string; email?: string; autoCheck?: boolean }) =>
    apiRequest("POST", "/admin/accounts", data),
  browserLogin: (accountId?: string, proxy?: string) =>
    apiRequest("POST", "/admin/accounts/browser-login", { id: accountId, accountId, proxy }),
  renewAllAccounts: () => apiRequest("POST", "/admin/accounts/renew-all"),
  checkAccountQuota: (accountId: string) =>
    apiRequest<{ ok: boolean; quota?: AccountQuota; account?: Account }>(
      "POST",
      `/admin/accounts/${encodeURIComponent(accountId)}/quota`,
      {}
    ),
  checkAllAccountsQuota: (accountIds?: string[]) =>
    apiRequest<{
      ok: boolean
      results: Array<{ ok: boolean; account_id?: string; quota?: AccountQuota; error?: string }>
      checked: number
      failed: number
      total: number
    }>(
      "POST",
      "/admin/accounts/quota-all",
      accountIds && accountIds.length > 0 ? { account_ids: accountIds } : {}
    ),
  setAccountProxy: (accountId: string, proxy: string) =>
    apiRequest("POST", `/admin/accounts/${accountId}/proxy`, { proxy }),

  deleteAccount: (accountId: string) =>
    apiRequest("DELETE", `/admin/accounts/${accountId}`),
  batchDeleteAccounts: (ids: string[]) =>
    apiRequest("POST", "/admin/accounts/batch-delete", { ids }),

  // Proxies
  getProxies: async () => {
    const res = await apiRequest<{ proxies: ProxyItem[] }>("GET", "/admin/proxies")
    return res.proxies || []
  },
  importProxies: (text: string, autoAssign = true, replace = false) =>
    apiRequest("POST", "/admin/proxies", { text, auto_assign: autoAssign, replace }),
  deleteProxy: (proxyId: string) =>
    apiRequest("DELETE", `/admin/proxies/${proxyId}`),
  clearAllProxies: () =>
    apiRequest("DELETE", "/admin/proxies"),
  checkProxy: (proxy: string) =>
    apiRequest<{ ok: boolean; ip?: string; country?: string; country_code?: string; latency_ms?: number }>(
      "POST",
      "/admin/proxies/check",
      { proxy }
    ),
  checkAllProxies: () =>
    apiRequest<{ ok: boolean; results: any[]; proxies: ProxyItem[] }>(
      "POST",
      "/admin/proxies/check-all"
    ),

  // Shopee Crawler & Affiliate Open API
  extractShopee: async (url: string) => {
    return apiRequest<{
      ok: boolean
      title: string
      clean_title?: string
      images: string[]
      image_details?: Array<{ name: string; url: string; dataUrl: string; size: number }>
      price?: string
      description?: string
      attributes?: Array<{ name: string; value: string }>
      specs_text?: string
    }>("POST", "/admin/shopee/extract", { url })
  },
  testShopeeAffiliate: async (params?: { appId?: string; secret?: string }) =>
    apiRequest<AffiliateTestResponse>("POST", "/admin/shopee/affiliate/test", params || {}),
  searchShopeeAffiliate: async (params: AffiliateSearchParams) =>
    apiRequest<AffiliateSearchResponse>("POST", "/admin/shopee/affiliate/search", params),
  searchShopeeAffiliateShops: async (params: AffiliateShopSearchParams) =>
    apiRequest<AffiliateShopSearchResponse>("POST", "/admin/shopee/affiliate/shops", params),
  resolveShopeeAffiliateInput: async (params: { input: string; appId?: string; secret?: string }) =>
    apiRequest<AffiliateResolveResponse>("POST", "/admin/shopee/affiliate/resolve", params),

  // Batch rows persistence
  getBatchRows: async () => {
    const res = await apiRequest<{ rows: BatchRow[] }>("GET", "/admin/batch-rows")
    if (!Array.isArray(res.rows)) throw new Error("Không đọc được danh sách sản phẩm")
    return res.rows
  },
  saveBatchRows: (rows: BatchRow[]) => apiRequest("POST", "/admin/batch-rows", { rows }),
  prepareCreative: (items: any[]) => apiRequest<{ results: Array<{ rowId: string; task?: Task; error?: string }> }>("POST", "/admin/creative/prepare", { items }),
  generateCreativeBatch: (items: any[]) => apiRequest<{ results: Array<{ rowId: string; task?: Task; error?: string }> }>("POST", "/admin/creative/generate", { items }),
  compileCreative: async (plan: CreativePlan, source?: any) => (await apiRequest<{ plan: CreativePlan }>("POST", "/admin/creative/compile", { plan, source })).plan,
  cancelTask: (id: string) => apiRequest("POST", `/admin/tasks/${encodeURIComponent(id)}/cancel`, {}),
  planCreative: async (input: CreativeInput) => (await apiRequest<{ plan: CreativePlan }>("POST", "/admin/creative/plan", input)).plan,

  // Persistent KOL Library
  getKolLibrary: () => kolLibrarySession.refresh(),
  saveKolLibrary: async (kols: KolItem[], active_id?: string) => {
    const library = { kols, active_id: active_id || "" }
    const res = await apiRequest("POST", "/admin/kol-library", library)
    kolLibrarySession.publish(library)
    return res
  },
  getVoicePresets: async () => {
    const res = await apiRequest<{ ok: boolean; presets: VoicePreset[] }>("GET", "/admin/voice-presets")
    return res.presets || []
  },

  prepareBrief: async (input: CreativeInput): Promise<CreativeBrief> => (await apiRequest<{ brief: CreativeBrief }>("POST", "/admin/creative/brief", input)).brief,

  // Tasks & Generation
  getTasks: async (limit = 100) => {
    const res = await apiRequest<{ tasks: Task[] }>("GET", `/admin/tasks?limit=${limit}`)
    return (res.tasks || []).map(t => ({ ...t, mode: t.mode || (t as any).type || "video" }))
  },
  recoverTask: (id: string, thread_url?: string) =>
    apiRequest<{ ok: boolean; task: Task }>("POST", `/admin/tasks/${encodeURIComponent(id)}/recover`, { thread_url }),
  submitGenerate: (params: {
    mode: "video" | "image"
    characterMode?: CharacterMode
    creativeWorkflow?: "muse_direct" | "muse_controlled"
    autoCreative?: boolean
    creativeInput?: CreativeInput
    attributes?: Array<{ name: string; value: string }>
    description?: string
    rowId?: string
    prompt: string
    title?: string
    productTitle?: string
    aspectRatio?: string
    duration?: string
    resolution?: string
    language?: string
    voiceover?: boolean
    voiceEngine?: "f5" | "edge" | "none"
    voicePreset?: string
    duckVolume?: number
    voiceSample?: string
    scriptText?: string
    presetId?: string
    creativePlan?: CreativePlan
    niche?: string
    cameraFocus?: "pov" | "balanced" | "kol"
    povPercent?: number
    crowdExtras?: number
    customSetting?: string
    mainKolCount?: number
    aiGenderMix?: AiGenderMix
    bgmGenre?: string
    adReady?: boolean
    variationSeed?: string
    previousPresetId?: string
    characterImage?: string
    characterImages?: string[]
    characterLabels?: string[]
    productImages?: string[]
    referenceImage?: string | { name: string; mime: string; b64: string }
    referenceImages?: Array<{ name?: string; mime?: string; b64?: string; role?: string } | string>
    accountId?: string
    async?: boolean
  }) => apiRequest("POST", "/admin/generate", { ...params, async: true }),
  getQuality: (id: string) => apiRequest<{task: Task}>("GET", `/admin/tasks/${encodeURIComponent(id)}/quality`),
  repairQualitySegment: (id:string, segment:number, issue:string) => apiRequest<{task:Task}>("POST", `/admin/tasks/${encodeURIComponent(id)}/quality`, {repairSegment:segment,issue}),
  recheckQuality: (id: string) => apiRequest<{task:Task}>("POST", `/admin/tasks/${encodeURIComponent(id)}/quality`, {recheck:true}),
  approveQuality: (id: string) => apiRequest<{task: Task}>("POST", `/admin/tasks/${encodeURIComponent(id)}/quality`, {approve: true}),
  clearTasks: () => apiRequest("DELETE", "/admin/tasks"),

  // Media & Showcase
  getMedia: () => mediaLibrarySession.refresh(),
  renewMediaUrls: (name?: string) => {
    if (name) renewMediaNames.add(name)
    else mediaLibrarySession.getSnapshot().data?.forEach(item => renewMediaNames.add(item.name))
    return mediaLibrarySession.refresh()
  },

  // Logs
  getLogs: async () => {
    const res = await apiRequest<{ logs: Array<string | { time?: string; level?: string; message?: string }> }>("GET", "/admin/logs")
    return (res.logs || []).map((entry) => typeof entry === "string" ? entry :
      [entry?.time, entry?.level, entry?.message].filter(Boolean).join(" · "))
  },

  // Chrome Process Control
  getChromeStatus: () => chromeSession.refresh(),
  showChrome: async (accountId?: string) => {
    try { return await apiRequest<{ ok: boolean; needsSelection?: boolean }>("POST", "/admin/chrome/show", { accountId }) }
    finally { await chromeSession.refresh().catch(() => {}) }
  },
  hideChrome: async () => {
    try { return await apiRequest("POST", "/admin/chrome/hide") }
    finally { await chromeSession.refresh().catch(() => {}) }
  },
  setAccountNetwork: (id: string, mode: "proxy" | "urban") => apiRequest("POST", `/admin/accounts/${id}/network`, { mode }),
  openAccountChrome: async (id: string, urban = false) => {
    try { return await apiRequest("POST", `/admin/accounts/${id}/${urban ? "urban-setup" : "open-chrome"}`) }
    finally { await chromeSession.refresh().catch(() => {}) }
  },
  closeAccountChrome: async (id: string) => {
    try { return await apiRequest("POST", `/admin/accounts/${id}/chrome-close`) }
    finally { await chromeSession.refresh().catch(() => {}) }
  },
  checkChromeIp: (id: string) => apiRequest<ChromeIp>("POST", `/admin/accounts/${id}/chrome-ip`),
  closeChrome: () => apiRequest("POST", "/admin/chrome/close"),

  // Native Tauri commands
  chooseDownloadFolder: async () => {
    if (typeof window !== "undefined" && window.__TAURI__?.core) {
      return window.__TAURI__.core.invoke<{ canceled: boolean; folderPath?: string }>(
        "choose_download_folder"
      )
    }
    return { canceled: true }
  },
  exportMediaFiles: async (filenames: string[], targetDir: string) => {
    if (typeof window !== "undefined" && window.__TAURI__?.core) {
      return window.__TAURI__.core.invoke("export_media_files", {
        filenames,
        target_dir: targetDir,
      })
    }
    throw new Error("Chỉ hỗ trợ trong ứng dụng macOS")
  },
  openMediaFolder: async () => {
    if (typeof window !== "undefined" && window.__TAURI__?.core) {
      return window.__TAURI__.core.invoke("open_media_folder")
    }
  },
  revealInFinder: async (filename: string): Promise<boolean> => {
    if (typeof window !== "undefined" && window.__TAURI__?.core) {
      try {
        return await window.__TAURI__.core.invoke<boolean>("reveal_in_finder", { filename })
      } catch (e) {
        console.warn("Failed to reveal in Finder:", e)
      }
    }
    return false
  },
  saveSingleMediaFile: async (
    filename: string
  ): Promise<{ saved: boolean; path?: string; canceled?: boolean }> => {
    if (typeof window !== "undefined" && window.__TAURI__?.core) {
      try {
        return await window.__TAURI__.core.invoke<{ saved: boolean; path?: string; canceled?: boolean }>(
          "save_single_media_file",
          { filename }
        )
      } catch (e) {
        console.warn("Failed to save media file:", e)
        throw e
      }
    }
    return { saved: false, canceled: true }
  },
  saveCookieExtension: async () => {
    if (typeof window !== "undefined" && window.__TAURI__?.core) {
      return window.__TAURI__.core.invoke("save_cookie_extension")
    }
    window.open(`${BASE_URL}/admin/extension.zip`, "_blank")
  },
  getSignedMediaUrl: async (filename: string): Promise<string> => {
    if (typeof window !== "undefined" && window.__TAURI__?.core) {
      try {
        return await window.__TAURI__.core.invoke<string>("get_signed_media_url", { filename })
      } catch (e) {
        console.warn("Failed to get signed media url via tauri invoke:", e)
      }
    }
    const clean = filename
      .replace(/^\/admin\/media\//, "")
      .replace(/^\/v1\/media\//, "")
      .replace(/^media\//, "")
    return `${BASE_URL}/v1/media/${encodeURIComponent(clean)}`
  },
}
