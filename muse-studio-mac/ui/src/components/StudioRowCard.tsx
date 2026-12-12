"use client"

import React, { useEffect, useState } from "react"
import {
  Sparkles,
  Copy,
  Play,
  Trash2,
  Image as ImageIcon,
  AlertCircle,
  RefreshCw,
  Clock,
  UserCheck,
  MapPin,
  Square,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ShopeeIcon } from "@/components/icons/SocialIcons"
import { Account, BatchRow, AiGenderMix } from "@/lib/api"
import { rowCharacterMode, rowCharacterImages } from "@/lib/studio-session"

const formatElapsed = (sec: number) => {
  const safe = Math.max(0, Math.floor(sec))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}

function LiveElapsedTimer({ startedAtMs }: { startedAtMs?: number }) {
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [startedAtMs])
  const elapsed = startedAtMs ? Math.max(0, Math.floor((nowMs - startedAtMs) / 1000)) : 0
  return (
    <div
      className="w-full h-5 px-1 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10.5px] font-bold tabular-nums inline-flex items-center justify-center gap-0.5"
      title="Thời gian xử lý tính từ lúc lệnh được gửi vào Muse"
    >
      <Clock className="h-2.5 w-2.5 shrink-0" />
      <span>{formatElapsed(elapsed)}</span>
    </div>
  )
}

const formatAiKolBadge = (count: number, mix: AiGenderMix) => {
  if (count === 0) return "0 KOL · Chỉ SP"
  if (mix === "male") return `AI · ${count} Nam`
  if (mix === "female") return `AI · ${count} Nữ`
  if (mix === "mixed" && count > 1) return `AI · ${count} Nam/Nữ`
  return `AI · ${count} KOL`
}

export interface StudioRowCardProps {
  row: BatchRow
  isChecked: boolean
  accounts: Account[]
  selectedPreset: string
  crowdExtrasDefault: number
  mainKolCountDefault: number
  aiGenderMixDefault: AiGenderMix
  kolImageById: Record<string, string>
  nicheOptions: Array<{ id: string; label: string; short?: string; icon?: string }>
  reviewPresets: Array<{ id: string; name: string; prompt: string }>
  onToggleSelect: (id: string) => void
  onOpenImagePicker: (row: BatchRow) => void
  onViewSpecs: (row: BatchRow) => void
  onOpenKolPicker: (row: BatchRow) => void
  onRowPresetChange: (rowId: string, val: string) => void
  onRowNicheChange: (rowId: string, nicheId: string) => void
  onTogglePov: (rowId: string) => void
  onToggleVoiceover: (rowId: string) => void
  onRowCrowdChange: (rowId: string, num: number) => void
  onOpenSettingDialog: (row: BatchRow) => void
  onRowAccountChange: (rowId: string, accountId: string) => void
  onRowRatioChange: (rowId: string, ratio: string) => void
  onRowDurationChange: (rowId: string, dur: string) => void
  onStopTask: (row: BatchRow) => void
  onOpenVideo: (row: BatchRow) => void
  onRenderSingle: (row: BatchRow) => void
  onOpenError: (row: BatchRow) => void
  onDuplicateSingle: (row: BatchRow) => void
  onDeleteSingle: (rowId: string) => void
}

export const StudioRowCard = React.memo(function StudioRowCard({
  row,
  isChecked,
  accounts,
  selectedPreset,
  crowdExtrasDefault,
  mainKolCountDefault,
  aiGenderMixDefault,
  kolImageById,
  nicheOptions,
  reviewPresets,
  onToggleSelect,
  onOpenImagePicker,
  onViewSpecs,
  onOpenKolPicker,
  onRowPresetChange,
  onRowNicheChange,
  onTogglePov,
  onToggleVoiceover,
  onRowCrowdChange,
  onOpenSettingDialog,
  onRowAccountChange,
  onRowRatioChange,
  onRowDurationChange,
  onStopTask,
  onOpenVideo,
  onRenderSingle,
  onOpenError,
  onDuplicateSingle,
  onDeleteSingle,
}: StudioRowCardProps) {
  const displayNiche = row.creativePlan?.analysis?.niche || row.niche
  const nicheObj = nicheOptions.find((n) => n.id === displayNiche)
  const isRowPov = (row.povPercent !== undefined && row.povPercent >= 100) || row.cameraFocus === "pov"
  const isRowProductFirst = !isRowPov && ((row.povPercent !== undefined && row.povPercent >= 40) || row.cameraFocus === "balanced")
  const effectiveExtras = row.crowdExtras !== undefined ? row.crowdExtras : crowdExtrasDefault
  const charMode = rowCharacterMode(row)
  const charImgs = rowCharacterImages(row)
  const resolveKolThumb = (src?: string) => {
    if (!src) return "/placeholder-avatar.png"
    if (src.startsWith("/admin/kol-image/") && !src.includes("signature=")) {
      const id = decodeURIComponent(src.slice("/admin/kol-image/".length).split("?")[0])
      if (kolImageById[id]) return kolImageById[id]
    }
    return src
  }
  const isBusy = row.status === "queued" || row.status === "rendering" || row.status === "crawling"

  return (
    <div
      style={{ contentVisibility: "auto", containIntrinsicSize: "1px 116px" }}
      className={`group relative bg-white border rounded-2xl p-3.5 transition-colors shadow-xs hover:shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
        isChecked
          ? "border-orange-400 bg-orange-50/20 ring-1 ring-orange-300"
          : "border-slate-200/90 hover:border-slate-300"
      }`}
    >
      {/* Left: Checkbox + Product Hero Thumbnail (+ Timer & Stop under thumb) + Metadata */}
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <div className="flex items-start gap-3 shrink-0 pt-0.5">
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => onToggleSelect(row.id)}
            className="mt-8 h-4 w-4 rounded text-orange-600 focus:ring-orange-500 border-slate-300 cursor-pointer"
          />

          <div className="flex flex-col items-center gap-1 w-20 shrink-0">
            <div
              onClick={() => onOpenImagePicker(row)}
              className="relative w-20 h-20 min-w-[80px] max-w-[80px] min-h-[80px] max-h-[80px] rounded-xl overflow-hidden bg-slate-100 border border-slate-200 group-hover:border-orange-400 cursor-pointer shrink-0 transition-transform active:scale-95 shadow-2xs"
              title="Click để chọn ảnh khác từ album Shopee"
            >
              <img
                src={row.selectedImage || row.images[0] || "/placeholder.png"}
                alt=""
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
              />
              <span className="absolute bottom-1 right-1 bg-black/75 backdrop-blur text-[9px] font-bold text-white px-1.5 py-0.5 rounded-md flex items-center gap-0.5 shadow-xs">
                <ImageIcon className="h-2.5 w-2.5" />
                {row.images?.length || 1}
              </span>
            </div>

            {isBusy && (
              <>
                {row.renderStartedAt ? (
                  <LiveElapsedTimer startedAtMs={row.renderStartedAt} />
                ) : (
                  <div
                    className={`w-full h-5 px-1 rounded-md border text-[10.5px] font-semibold inline-flex items-center justify-center gap-0.5 ${
                      row.status === "queued" || row.status === "crawling"
                        ? "bg-amber-50 text-amber-700 border-amber-200"
                        : "bg-slate-100 text-slate-600 border-slate-200"
                    }`}
                    title={
                      row.status === "queued" || row.status === "crawling"
                        ? "Đang chờ tới lượt; đồng hồ bắt đầu chạy khi gửi lệnh vào Muse"
                        : "Đang mở Muse & nạp ảnh; đồng hồ bắt đầu chạy ngay khi gửi lệnh"
                    }
                  >
                    <Clock className="h-2.5 w-2.5 shrink-0" />
                    <span>{row.status === "queued" || row.status === "crawling" ? "Chờ lượt" : "Chờ gửi"}</span>
                  </div>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => onStopTask(row)}
                  className="h-6 w-full px-1.5 text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-md inline-flex items-center justify-center gap-1 cursor-pointer"
                  title="Dừng tác vụ đang chạy cho thẻ này"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  <span>Dừng</span>
                </Button>
              </>
            )}

            {!isBusy && (row.status === "done" || !!row.videoUrl) && row.renderDurationSec !== undefined && (
              <div
                className="w-full h-5 px-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10.5px] font-semibold tabular-nums inline-flex items-center justify-center gap-0.5"
                title="Tổng thời gian tạo xong video"
              >
                <Clock className="h-2.5 w-2.5 shrink-0" />
                <span>{formatElapsed(row.renderDurationSec)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Center: Tags, Title & Uniform h-7 Pills */}
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-50 text-orange-600 border border-orange-200">
              <ShopeeIcon className="h-2.5 w-2.5 fill-current" />
              Shopee
            </span>
            {displayNiche && (
              <Select
                value={nicheObj?.id || "general_lifestyle"}
                onValueChange={(val) => {
                  if (!isBusy) onRowNicheChange(row.id, val)
                }}
                disabled={isBusy}
              >
                <SelectTrigger
                  className="h-5 w-auto gap-1 text-[10px] font-semibold px-2 py-0 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200 shadow-none"
                  title="Bấm để đổi ngách sản phẩm cho video này"
                >
                  <span>
                    {nicheObj?.icon || "📦"} {nicheObj?.short || nicheObj?.label || displayNiche}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {nicheOptions.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id} className="text-xs">
                      {opt.icon} {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {row.specs_text && (
              <button
                type="button"
                onClick={() => onViewSpecs(row)}
                className="text-[10px] font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-2 py-0.5 rounded-full transition-colors cursor-pointer"
              >
                🏷️ {row.attributes?.length || 1} thông số • Xem full
              </button>
            )}
            {row.commissionRate !== undefined && row.commissionRate > 0 && (
              <span
                className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-full"
                title={
                  row.estimatedCommission
                    ? `Hoa hồng ước tính ~${Math.round(row.estimatedCommission).toLocaleString("vi-VN")}đ/đơn`
                    : "Tỷ lệ hoa hồng Shopee Affiliate"
                }
              >
                💰 HH {row.commissionRate}%
                {row.estimatedCommission ? ` (~${Math.round(row.estimatedCommission).toLocaleString("vi-VN")}đ)` : ""}
              </span>
            )}
          </div>

          <h4
            className="text-sm font-bold text-slate-900 line-clamp-2 leading-snug group-hover:text-orange-600 transition-colors cursor-pointer"
            onClick={() => onOpenImagePicker(row)}
            title={row.title}
          >
            {row.title}
          </h4>

          <div className="flex items-center gap-1.5 flex-wrap text-[11px] pt-0.5">
            {/* KOL Selector Chip */}
            <button
              type="button"
              onClick={() => { if (!isBusy) onOpenKolPicker(row) }}
              className="h-7 inline-flex items-center gap-1.5 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200/80 text-slate-700 transition-colors cursor-pointer shrink-0"
              title={row.kolNames && row.kolNames.length > 1 ? `KOLs: ${row.kolNames.join(", ")}` : "Đổi diễn viên KOL cho video này"}
            >
              {charMode === "generated" ? (
                <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : row.kolImages && row.kolImages.length > 1 ? (
                <div className="flex -space-x-1.5 overflow-hidden">
                  {row.kolImages.map((img, i) => (
                    <img
                      key={i}
                      src={resolveKolThumb(img)}
                      alt=""
                      loading="lazy"
                      className="h-4 w-4 rounded-full object-cover ring-1 ring-white"
                    />
                  ))}
                </div>
              ) : (
                <img
                  src={resolveKolThumb(charImgs[0])}
                  alt=""
                  loading="lazy"
                  className="h-4 w-4 rounded-full object-cover border border-white"
                />
              )}
              <span className="font-semibold text-[11px] max-w-[104px] truncate">
                {charMode === "generated"
                  ? formatAiKolBadge(row.mainKolCount ?? mainKolCountDefault, row.aiGenderMix ?? aiGenderMixDefault)
                  : row.kolImages && row.kolImages.length > 1
                    ? `${row.kolImages.length} KOLs`
                    : row.kolName || "Chọn KOL"}
              </span>
            </button>

            {/* Review Preset */}
            <Select
              value={row.presetId || selectedPreset}
              onValueChange={(val) => onRowPresetChange(row.id, val)}
            >
              <SelectTrigger
                className={`h-7 text-[11px] font-semibold rounded-lg px-2.5 max-w-[175px] shrink-0 truncate ${
                  (row.presetId || selectedPreset) === "auto"
                    ? "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100"
                    : "bg-amber-50 text-amber-800 border-amber-200/80 hover:bg-amber-100"
                }`}
                title={(row.presetId || selectedPreset) === "auto" ? "Tự động chọn kịch bản phù hợp nhất theo sản phẩm" : "Đổi kịch bản video"}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value="auto" className="text-xs font-bold text-indigo-700">
                  ✨ Tự động theo SP
                </SelectItem>
                {reviewPresets.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Camera Mode Badge */}
            <button
              type="button"
              onClick={() => onTogglePov(row.id)}
              className={`h-7 inline-flex items-center text-[11px] font-semibold px-2.5 rounded-lg whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                isRowPov
                  ? "bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100"
                  : isRowProductFirst && ((row.mainKolCount ?? mainKolCountDefault) > 0 || charMode === "reference")
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                  : "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
              }`}
              title="Bấm để đổi nhanh: ⚖️ Tập trung SP ➔ 🎬 Góc toàn ➔ 🎥 POV (Góc thứ 1)"
            >
              {isRowPov
                ? "🎥 POV (Góc thứ 1)"
                : (row.mainKolCount ?? mainKolCountDefault) === 0 && charMode === "generated"
                ? "🎬 Góc thường (0 KOL)"
                : isRowProductFirst
                ? "⚖️ Tập trung SP"
                : row.kolNames && row.kolNames.length > 1
                ? `👥 ${row.kolNames.length} KOLs · Góc toàn`
                : "🎬 Góc toàn / KOL"}
            </button>

            {/* Voiceover Toggle */}
            <button
              type="button"
              onClick={() => onToggleVoiceover(row.id)}
              className="h-7 inline-flex items-center px-2.5 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap border border-slate-200 cursor-pointer transition-colors shrink-0"
              title="Bật/tắt hội thoại Muse gốc"
            >
              {row.voiceover === false ? "Không thoại" : "Muse gốc"}
            </button>

            {/* Crowd Extras Quick Select */}
            <Select
              value={String(effectiveExtras)}
              onValueChange={(val) => onRowCrowdChange(row.id, parseInt(val, 10))}
            >
              <SelectTrigger
                className={`h-7 text-[11px] font-semibold rounded-lg px-2 shrink-0 w-auto gap-1 ${
                  effectiveExtras < 0
                    ? "bg-indigo-50 text-indigo-700 border-indigo-200/80 hover:bg-indigo-100"
                    : effectiveExtras > 0
                    ? "bg-amber-50 text-amber-700 border-amber-200/80 hover:bg-amber-100"
                    : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200"
                }`}
                title="Đổi nhanh số diễn viên phụ / quần chúng cho riêng thẻ này"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="-1" className="text-xs font-semibold text-indigo-700">
                  ✨ Tự động phụ
                </SelectItem>
                {([0, 3, 5, 10, 12, 20].includes(effectiveExtras) || effectiveExtras < 0
                  ? [0, 3, 5, 10, 12, 20]
                  : [0, 3, 5, 10, 12, 20, effectiveExtras].sort((a, b) => a - b)
                ).map((n) => (
                  <SelectItem key={n} value={String(n)} className="text-xs">
                    {n === 0 ? "0 phụ" : `+${n} phụ`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Custom Setting */}
            <button
              type="button"
              onClick={() => onOpenSettingDialog(row)}
              className={`h-7 inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 rounded-lg whitespace-nowrap border cursor-pointer transition-colors shrink-0 ${
                row.customSetting && row.customSetting.trim()
                  ? "text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200"
                  : "text-slate-600 bg-slate-100 hover:bg-slate-200 border-slate-200"
              }`}
              title="Click để tuỳ chỉnh bối cảnh cho video này"
            >
              <MapPin className="h-3 w-3 text-emerald-600 shrink-0" />
              <span>
                {row.customSetting && row.customSetting.trim()
                  ? `Bối cảnh: ${row.customSetting.length > 18 ? row.customSetting.slice(0, 16) + "..." : row.customSetting}`
                  : "Bối cảnh: Tự động"}
              </span>
            </button>
          </div>

          {/* Error details are shown in a 3s corner toast when clicking the Lỗi pill */}
        </div>
      </div>

      {/* Right: 2-Row Cleanly Aligned h-7 Controls Bar (Copy + Delete back beside status button) */}
      <div className="flex flex-col items-end justify-center gap-1.5 shrink-0 border-t lg:border-t-0 pt-2 lg:pt-0 border-slate-100 w-full lg:w-auto">
        <div className="flex items-center gap-2 w-full lg:w-auto justify-between lg:justify-end">
          {/* Account Selector */}
          <Select
            value={row.accountId || accounts[0]?.id || ""}
            onValueChange={(val) => onRowAccountChange(row.id, val)}
          >
            <SelectTrigger className="h-7 text-[11px] font-bold text-sky-700 bg-sky-50 border-sky-200 rounded-lg px-2.5 hover:bg-sky-100 w-[116px] shrink-0 truncate">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {accounts.map((acc, i) => (
                <SelectItem key={acc.id} value={acc.id} className="text-xs">
                  {acc.name || `Nick Muse #${i + 1}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Status Badge / Play Video / Create */}
          <div className="shrink-0 min-w-[76px] flex justify-center">
            {row.status === "done" || row.videoUrl ? (
              <Button
                size="sm"
                onClick={() => onOpenVideo(row)}
                className="h-7 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg px-2.5 flex items-center gap-1.5 shadow-2xs cursor-pointer"
                title="Video đã render xong! Nhấn vào để mở xem trực tiếp"
              >
                <Play className="h-3 w-3 fill-current text-emerald-200" />
                <span>Xong</span>
              </Button>
            ) : row.status === "rendering" ? (
              <div
                className="h-7 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-blue-50 text-blue-600 text-xs font-bold border border-blue-200 cursor-help tabular-nums"
                title={row.progress_text || `Đang tạo video (${Math.min(99, Math.max(1, row.progress || 5))}%)`}
              >
                <RefreshCw className="h-3 w-3 animate-spin shrink-0" />
                <span>{`${Math.min(99, Math.max(1, row.progress || 5))}%`}</span>
              </div>
            ) : row.status === "crawling" ? (
              <div
                className="h-7 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-amber-50 text-amber-700 text-xs font-bold border border-amber-200 tabular-nums"
                title={row.progress_text || "Đang chờ lượt"}
              >
                <RefreshCw className="h-3 w-3 animate-spin shrink-0" />
                <span>{`${row.progress || 0}%`}</span>
              </div>
            ) : row.status === "queued" ? (
              <div className="h-7 inline-flex items-center gap-1 px-2 rounded-lg bg-amber-50 text-amber-700 text-[11px] font-bold border border-amber-200">
                <Clock className="h-3 w-3" /> Hàng chờ
              </div>
            ) : row.status === "error" ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onOpenError(row)}
                className="h-7 text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg px-2.5 flex items-center gap-1 border border-rose-200 shadow-2xs cursor-pointer"
                title={row.errorMsg || "Có lỗi xảy ra. Nhấn để xem chi tiết."}
              >
                <AlertCircle className="h-3.5 w-3.5 text-rose-500" />
                <span>Lỗi</span>
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => onRenderSingle(row)}
                className="h-7 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white rounded-lg px-2.5 flex items-center gap-1 shadow-2xs cursor-pointer"
                title="Nhấn để bắt đầu tạo AI cho riêng video này"
              >
                <Sparkles className="h-3 w-3 text-amber-200" />
                <span>Tạo ngay</span>
              </Button>
            )}
          </div>

          {/* Duplicate + Delete */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onDuplicateSingle(row)}
              className="h-7 w-7 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              title="Nhân bản dòng này"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteSingle(row.id)}
              className="h-7 w-7 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
              title="Xoá dòng này"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Bottom row: Per-card Quick Ratio & Duration Selectors */}
        <div className="flex items-center gap-1.5">
          <Select
            value={row.aspectRatio || "9:16"}
            onValueChange={(val) => onRowRatioChange(row.id, val)}
          >
            <SelectTrigger
              className="h-7 text-[11px] font-bold text-slate-700 bg-slate-50 border-slate-200 rounded-lg px-2 hover:bg-slate-100 w-[68px] shrink-0"
              title="Đổi nhanh khung hình video"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {["9:16", "16:9", "1:1"].map((r) => (
                <SelectItem key={r} value={r} className="text-xs font-semibold">
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={row.duration || "30s"}
            onValueChange={(val) => onRowDurationChange(row.id, val)}
          >
            <SelectTrigger
              className="h-7 text-[11px] font-bold text-slate-700 bg-slate-50 border-slate-200 rounded-lg px-2 hover:bg-slate-100 w-[62px] shrink-0"
              title="Đổi nhanh khoảng thời gian video"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {["15s", "30s", "40s", "60s"].map((d) => (
                <SelectItem key={d} value={d} className="text-xs font-semibold">
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  )
})
