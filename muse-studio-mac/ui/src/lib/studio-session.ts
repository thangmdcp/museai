import type { BatchRow, Task } from "./api"

export type ImportedShopeeProduct = {
  url: string
  title: string
  price?: string
  cleanUrls: string[]
  primaryImg: string
  selectedImgsList: string[]
  description?: string
  attributes?: Array<{ name: string; value: string }>
  specs_text?: string
  affiliateLink?: string
  commissionRate?: number
  estimatedCommission?: number
  salesCount?: number
}

export function selectSmartShopeeImages(rawImages: any[], fallbackImageUrl = ""): {
  cleanUrls: string[]
  primaryImg: string
  selectedImgsList: string[]
} {
  const cleanUrls: string[] = []
  if (Array.isArray(rawImages)) {
    for (const img of rawImages) {
      if (typeof img === "string" && img.startsWith("http")) {
        cleanUrls.push(img)
      } else if (img && typeof img === "object" && img.url) {
        cleanUrls.push(String(img.url))
      } else if (img && typeof img === "object" && img.dataUrl) {
        cleanUrls.push(String(img.dataUrl))
      }
    }
  }
  if (cleanUrls.length === 0 && fallbackImageUrl) {
    cleanUrls.push(fallbackImageUrl)
  }
  let primaryImg = cleanUrls[0] || ""
  let selectedImgsList: string[] = []
  if (cleanUrls.length >= 4) {
    primaryImg = cleanUrls[1]
    selectedImgsList = [cleanUrls[1], cleanUrls[2], cleanUrls[3]]
    if (cleanUrls.length >= 5) selectedImgsList.push(cleanUrls[4])
  } else if (cleanUrls.length > 0) {
    primaryImg = cleanUrls[0]
    selectedImgsList = cleanUrls.slice(0, Math.min(cleanUrls.length, 4))
  }
  return { cleanUrls, primaryImg, selectedImgsList }
}

/** Muse allows at most 8 total reference images (KOL characters + product images). */
export function maxProductImagesForKol(kolCount: number): number {
  return Math.max(1, 8 - Math.max(0, kolCount))
}

export function capProductImagesForLimit(
  rawProducts: string[],
  primaryImg: string | undefined,
  kolCount: number
): string[] {
  const maxAllowed = maxProductImagesForKol(kolCount)
  const deduped = Array.from(new Set(rawProducts.filter(Boolean)))
  const ordered =
    primaryImg && deduped.includes(primaryImg)
      ? [primaryImg, ...deduped.filter((u) => u !== primaryImg)]
      : deduped
  return ordered.slice(0, maxAllowed)
}

// Signed local URLs expire/rotate without changing the underlying media.
// Compare and persist the file identity, never its temporary signature.
export function canonicalMediaUrl(value?: string): string {
  if (!value) return ""
  let path = value
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value)
      if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return value
      path = url.pathname
    } catch { return value }
  }
  const match = path.match(/^\/(?:v1|admin)\/media\/([^?#]+)(?:[?#].*)?$/)
  if (!match) return value
  try { return `/v1/media/${encodeURIComponent(decodeURIComponent(match[1]))}` }
  catch { return value }
}

export function reconcileCompletedRow(row: BatchRow, taskId: string | undefined, videoUrl?: string, renderDurationSec?: number): BatchRow {
  const url = canonicalMediaUrl(videoUrl || row.videoUrl)
  const resolvedDuration = renderDurationSec ?? row.renderDurationSec
  if (row.status === "done" && row.progress === 100 && row.progress_indeterminate !== true
    && canonicalMediaUrl(row.videoUrl) === url && (!taskId || row.taskId === taskId)
    && resolvedDuration === row.renderDurationSec && !row.renderStartedAt) return row
  return { ...row, taskId: taskId || row.taskId, status: "done", progress: 100,
    progress_indeterminate: false, progress_text: "✓ Hoàn tất 100%", videoUrl: url || undefined,
    renderStartedAt: undefined, renderDurationSec: resolvedDuration }
}

// Share initial loading across repeated effects; a failed read can be retried.
export function createRowsResource(fetchRows: () => Promise<BatchRow[]>) {
  let request: Promise<BatchRow[]> | undefined
  return {
    load() {
      if (!request) {
        request = fetchRows().then(rows => {
          if (!Array.isArray(rows)) throw new Error("Dữ liệu sản phẩm không hợp lệ")
          return rows
        }).catch(error => { request = undefined; throw error })
      }
      return request
    },
  }
}

// Preparing a script is not a rendered video, even when its prompt contains
// the same product title. Internal children never own a Studio row.
export function rowCharacterMode(row: Partial<BatchRow>): "reference" | "generated" {
  return row.characterMode || (row.kolImages?.length || row.modelImage || row.kolImage || row.characterImages?.length ? "reference" : "generated")
}

export function rowCharacterImages(row: Partial<BatchRow>, pov = false): string[] {
  if (pov || rowCharacterMode(row) === "generated") return []
  return row.kolImages?.length ? row.kolImages : row.modelImage ? [row.modelImage] : row.kolImage ? [row.kolImage] : row.characterImages || []
}

export function generatedCharacters<T extends Partial<BatchRow>>(row: T): T & Partial<BatchRow> {
  return { ...row, characterMode: "generated", modelImage: "", kolImage: "", kolName: "", kolId: undefined,
    kolImages: [], kolNames: [], characterImages: [], voiceSample: undefined, creativePlan: undefined }
}

export function findStudioVideoTask(tasks: Task[], row: BatchRow): Task | undefined {
  const videos = tasks.filter(task => task.mode === "video" && !task.internal_parent)
  return videos.find(task => task.id === row.taskId)
    || videos.find(task => task.row_id === row.id)
}

export function canRecoverRow(row: BatchRow) {
  return row.status === "error" && !row.videoUrl && Boolean(row.taskId) && Boolean(
    row.thread_url || row.submission === "sent" || row.submission === "uncertain" || /kiểm tra thread/i.test(row.errorMsg || "")
  )
}

export type RecoveryItem = { row: BatchRow; thread: string }
export type RecoveryResult = { rowId: string; task?: Task; thread: string; error?: string }

// Request only a snapshot of the chosen tasks, once each. A failed task must
// not prevent the remaining selected tasks from being checked.
export async function recoverBatch(
  items: RecoveryItem[],
  recover: (id: string, thread: string) => Promise<{ task: Task }>,
  onResult: (result: RecoveryResult) => void,
) {
  const results: RecoveryResult[] = []
  const seen = new Set<string>()
  for (const { row, thread } of items) {
    if (!canRecoverRow(row) || !row.taskId || seen.has(row.taskId)) continue
    seen.add(row.taskId)
    let result: RecoveryResult
    try {
      const { task } = await recover(row.taskId, thread)
      result = { rowId: row.id, thread, task }
    } catch (error) {
      result = { rowId: row.id, thread, error: error instanceof Error ? error.message : String(error) }
    }
    results.push(result)
    onResult(result)
  }
  return results
}

export function applyRecoveryResult(row: BatchRow, result: RecoveryResult): BatchRow {
  if (result.error || !result.task) return { ...row, errorMsg: result.error || "Không đọc được tác vụ" }
  const task = result.task
  const common = { ...row, taskId: task.id, thread_url: task.thread_url || result.thread, submission: task.submission }
  if (task.status === "needs_review") {
    const draftUrl = (task as Task & { draft?: { url?: string } }).draft?.url
    if (draftUrl || row.videoUrl) {
      return { ...common, status: "done", progress: 100, progress_indeterminate: false, errorMsg: undefined, videoUrl: canonicalMediaUrl(draftUrl || row.videoUrl) || undefined }
    }
    return { ...common, status: "ready", progress: 0, progress_indeterminate: false, errorMsg: undefined }
  }
  if (task.status === "succeeded" || task.status === "completed") {
    const video = (task as Task & { result?: { video?: { url?: string; filename?: string } } }).result?.video
    const rawFinished = Number(task.finished_at || 0)
    const rawRenderStart = Number(task.render_started_at || 0)
    const providerMs = Number(task.metrics?.provider_wait_ms || 0)
    const durationSec = rawFinished > 0 && rawRenderStart > 0 && rawFinished >= rawRenderStart
      ? Math.max(1, rawFinished - rawRenderStart)
      : providerMs > 0
      ? Math.max(1, Math.round(providerMs / 1000))
      : row.renderDurationSec
    return { ...common, status: "done", progress: 100, progress_indeterminate: false, errorMsg: undefined,
      renderStartedAt: undefined, renderDurationSec: durationSec,
      videoUrl: canonicalMediaUrl(video?.url || (video?.filename ? `/admin/media/${encodeURIComponent(video.filename)}` : row.videoUrl)) || undefined }
  }
  if (["queued", "running", "recovering"].includes(task.status)) {
    const sentSec = Number(task.render_started_at || 0) || (task.submission === "sent" ? Number(task.last_submission_at || 0) : 0)
    return { ...common, status: task.status === "queued" ? "queued" : "rendering", progress: task.status === "queued" ? 0 : (task.progress || 5), progress_indeterminate: false,
      progress_text: task.progress_text || "", errorMsg: undefined,
      renderStartedAt: task.status === "queued" || sentSec <= 0 ? undefined : sentSec * 1000 }
  }
  return { ...common, status: "error", progress_indeterminate: false, errorMsg: task.error || "Tác vụ đã dừng" }
}
