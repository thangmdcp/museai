"use client"

import React, { useState, useEffect, useRef, useSyncExternalStore } from "react"
import {
  Film,
  Download,
  FolderOpen,
  Play,
  RotateCw,
  Search,
  X,
  CheckCircle2,
} from "lucide-react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { api, MediaItem, mediaLibrarySession } from "@/lib/api"

const EMPTY_MEDIA: MediaItem[] = []

function MediaThumbnail({ item }: { item: MediaItem }) {
  const source = item.thumbnail_url || (item.type === "image" ? item.url : "")
  const [failedSource, setFailedSource] = useState<string>()
  const attemptedRenewal = useRef(false)
  useEffect(() => { attemptedRenewal.current = false }, [item.name, item.modified, item.size])
  if (!source || failedSource === source) return <Film aria-label="Chưa tải được ảnh xem trước" className="h-8 w-8 text-slate-400" />
  return (
    <img
      src={source}
      alt={item.product_title || item.name}
      loading="lazy"
      className="h-full w-full object-cover group-hover/thumb:scale-105 transition-transform duration-300"
      onError={() => {
        setFailedSource(source)
        if (!attemptedRenewal.current) {
          attemptedRenewal.current = true
          void api.renewMediaUrls(item.name).catch(() => {})
        }
      }}
    />
  )
}

export const TabCompleted: React.FC<{ isActive: boolean }> = ({ isActive }) => {
  const library = useSyncExternalStore(mediaLibrarySession.subscribe, mediaLibrarySession.getSnapshot, mediaLibrarySession.getSnapshot)
  const mediaList = library.data || EMPTY_MEDIA
  const [isLoading, setIsLoading] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [selectedVideo, setSelectedVideo] = useState<MediaItem | null>(null)
  const selectedMedia = mediaList.find(item => item.name === selectedVideo?.name) || selectedVideo
  const renewedPreview = useRef<string | null>(null)
  const previewName = useRef<string | null>(null)
  previewName.current = isActive ? selectedVideo?.name || null : null
  useEffect(() => { renewedPreview.current = null }, [selectedVideo?.name, isActive])
  const renewPreview = () => {
    if (!isActive || !selectedVideo || renewedPreview.current === selectedVideo.name) return
    const name = selectedVideo.name
    renewedPreview.current = name
    void api.renewMediaUrls(name).catch(() => {
      if (previewName.current === name) setMessage("Không tải được media. Hãy đóng trình xem và thử lại.")
    })
  }
  const [message, setMessage] = useState("")
  const [searchQuery, setSearchQuery] = useState("")
  const [density, setDensity] = useState<"dense" | "normal" | "compact">("dense")

  const loadMedia = async () => {
    setIsLoading(true)
    try {
      await api.renewMediaUrls()
    } catch (err: any) {
      console.error("Error loading media:", err)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (!isActive) {
      videoRef.current?.pause()
      setSelectedVideo(null)
    }
  }, [isActive])

  // Close modal when pressing Escape key anywhere
  useEffect(() => {
    if (!isActive || !selectedVideo) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selectedVideo) {
        setSelectedVideo(null)
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isActive, selectedVideo])

  const showToast = (msg: string) => {
    setMessage(msg)
    setTimeout(() => setMessage(""), 4000)
  }

  const handleOpenFolder = async () => {
    try {
      await api.openMediaFolder()
      showToast("Đã mở thư mục lưu trữ media trên máy Mac")
    } catch (err: any) {
      showToast(`Không thể mở thư mục: ${err.message}`)
    }
  }

  const handleRevealFinder = async (filename: string) => {
    try {
      await api.revealInFinder(filename)
      showToast(`Đã mở và đánh dấu video trong Finder: ${filename.slice(0, 30)}...`)
    } catch (err: any) {
      showToast(`Lỗi mở Finder: ${err.message || err}`)
    }
  }

  const handleSaveSingle = async (filename: string) => {
    try {
      const res = await api.saveSingleMediaFile(filename)
      if (res.saved && res.path) {
        showToast(`Đã lưu video thành công: ${res.path.split("/").pop()}`)
      }
    } catch (err: any) {
      showToast(`Lỗi lưu video: ${err.message || err}`)
    }
  }

  const handleExportAll = async () => {
    try {
      const folderRes = await api.chooseDownloadFolder()
      if (!folderRes.canceled && folderRes.folderPath) {
        const filenames = mediaList.map((m) => m.name)
        await api.exportMediaFiles(filenames, folderRes.folderPath)
        showToast(`Đã xuất ${filenames.length} file vào thư mục thành công!`)
      }
    } catch (err: any) {
      showToast(`Lỗi xuất file: ${err.message}`)
    }
  }

  const filteredMedia = mediaList.filter((m) => {
    if (!searchQuery) return true
    const q = searchQuery.toLowerCase()
    return (
      m.name.toLowerCase().includes(q) ||
      (m.product_title && m.product_title.toLowerCase().includes(q))
    )
  })

  const getGridClasses = () => {
    switch (density) {
      case "compact":
        return "grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8 2xl:grid-cols-10 gap-2"
      case "dense":
        return "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-2.5"
      case "normal":
      default:
        return "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5"
    }
  }

  return (
    <div className="flex flex-col gap-3 pb-12">
      {library.error && (
        <div role="alert" className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <span>Không tải được kho video. {library.error}</span>
          <Button variant="outline" size="sm" disabled={isLoading} onClick={loadMedia}>Thử lại</Button>
        </div>
      )}
      {/* Top Action & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-white border border-slate-200/90 rounded-xl shadow-2xs">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 font-bold">
            <Film className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Kho Video & Media ({library.data ? `${filteredMedia.length}/${mediaList.length}` : library.error ? "—" : "Đang tải"})
              </h3>
              <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 font-bold px-1.5 py-0">
                Chuẩn 9:16 TikTok / Reels
              </Badge>
            </div>
            <p className="text-[11px] text-slate-500">
              Nhấp video để xem nhanh • [Finder] định vị file trong máy • [Tải về] lưu file tuỳ chọn
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {message && (
            <span className="flex items-center gap-1 text-xs text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg animate-in fade-in">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              {message}
            </span>
          )}

          {/* Search Box */}
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <Input
              type="text"
              placeholder="Tìm theo tên video..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-7.5 w-44 sm:w-56 pl-8 pr-6 text-xs bg-slate-50/70 border-slate-200 rounded-lg shadow-2xs"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
              >
                ✕
              </button>
            )}
          </div>

          {/* Density Toggle Buttons (4 Cột | 6 Cột | 8 Cột) */}
          <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setDensity("normal")}
              className={`px-2 py-1 rounded-md text-[10.5px] font-bold transition ${
                density === "normal"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              title="Chế độ 4 - 5 cột"
            >
              4 Cột
            </button>
            <button
              type="button"
              onClick={() => setDensity("dense")}
              className={`px-2 py-1 rounded-md text-[10.5px] font-bold transition ${
                density === "dense"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              title="Chế độ lưới dày 6 - 8 cột"
            >
              6 Cột
            </button>
            <button
              type="button"
              onClick={() => setDensity("compact")}
              className={`px-2 py-1 rounded-md text-[10.5px] font-bold transition ${
                density === "compact"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              title="Chế độ siêu dày 8 - 10 cột"
            >
              8 Cột
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={loadMedia}
            disabled={isLoading}
            className="h-7.5 px-2 text-xs font-semibold text-slate-700"
            title="Tải lại danh sách"
          >
            <RotateCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleOpenFolder}
            className="h-7.5 px-2.5 gap-1.5 text-xs font-semibold text-slate-700 border-amber-300/80 bg-amber-50/50 hover:bg-amber-100"
            title="Mở toàn bộ thư mục lưu trữ media trong Finder"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-600" />
            <span className="hidden md:inline text-amber-900 font-bold">Thư Mục Gốc</span>
          </Button>

          <Button
            size="sm"
            onClick={handleExportAll}
            disabled={mediaList.length === 0}
            className="h-7.5 px-3 gap-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Xuất Hàng Loạt</span>
          </Button>
        </div>
      </div>

      {/* Checklist hướng dẫn đăng video mới vào "Sẵn sàng làm quảng cáo" trên Facebook */}
      <div className="px-3 py-2 bg-emerald-50/70 border border-emerald-200/80 rounded-xl text-[11px] text-emerald-950 flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-bold text-emerald-800 whitespace-nowrap">🛡️ Checklist Facebook Partnership Ads (video mới đã xuất chuẩn MP4 + nhạc không lời):</span>
        <span><strong>1.</strong> Không bấm ghép thêm nhạc từ thư viện Facebook khi đăng Reels</span>
        <span><strong>2.</strong> Bật <em>Đối tác trả phí</em> &amp; <em>Cho phép đối tác quảng cáo</em></span>
        <span><strong>3.</strong> Kết nối đối tác ở mục <em>Get started / Quản lý quyền</em></span>
      </div>

      {/* Multi-Column Media Grid Showcase */}
      {!library.data ? (
        <div role="status" aria-busy={!library.error} className={getGridClasses()}>
          <span className="sr-only">{library.error ? "Chưa tải được kho video" : "Đang tải kho video…"}</span>
          {Array.from({ length: 8 }, (_, index) => <div key={index} className="aspect-[9/16] rounded-xl border border-slate-200 bg-slate-100" />)}
        </div>
      ) : filteredMedia.length === 0 ? (
        <Card className="py-20 text-center flex flex-col items-center justify-center bg-white border-slate-200/90">
          <div className="h-14 w-14 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
            <Film className="h-7 w-7" />
          </div>
          <p className="text-sm font-semibold text-slate-800">
            {mediaList.length === 0
              ? "Chưa có video nào hoàn thành"
              : "Không tìm thấy video nào phù hợp với từ khóa"}
          </p>
          <p className="text-xs text-slate-400 mt-1">
            Sau khi render xong ở Tab Studio, các video sẽ tự động lưu và xuất hiện tại đây.
          </p>
        </Card>
      ) : (
        <div className={getGridClasses()}>
          {filteredMedia.map((item) => (
            <Card
              key={item.name}
              className="group overflow-hidden bg-white border border-slate-200/90 hover:border-slate-300 shadow-2xs hover:shadow-xs transition flex flex-col"
            >
              {/* Vibrant Thumbnail Image with Play Overlay */}
              <div
                className="relative aspect-[9/16] bg-slate-900 flex items-center justify-center overflow-hidden cursor-pointer group/thumb"
                onClick={() => setSelectedVideo(item)}
              >
                <MediaThumbnail item={item} />

                {/* Dark gradient overlay for badge readability */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20 pointer-events-none" />

                {/* Centered Play Button Overlay */}
                {item.type === "video" && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="h-9 w-9 rounded-full bg-black/45 backdrop-blur-xs text-white border border-white/25 flex items-center justify-center shadow-lg group-hover/thumb:scale-110 group-hover/thumb:bg-white group-hover/thumb:text-slate-900 group-hover/thumb:border-transparent transition-all duration-200">
                      <Play className="h-4 w-4 fill-current ml-0.5" />
                    </div>
                  </div>
                )}

                {/* Top Badge: File Type */}
                <div className="absolute top-1.5 left-1.5">
                  <Badge className="bg-slate-900/80 backdrop-blur-xs text-white text-[9px] font-semibold px-1 py-0">
                    {item.type === "video" ? "MP4" : "IMG"}
                  </Badge>
                </div>

                {/* Bottom Badge: File Size */}
                <div className="absolute bottom-1.5 right-1.5 bg-black/70 backdrop-blur-xs text-white text-[8px] font-mono font-bold px-1.5 py-0.5 rounded">
                  {(item.size / 1024 / 1024).toFixed(1)} MB
                </div>
              </div>

              {/* Card Footer Details & Actions */}
              <div className="p-2 flex flex-col flex-1 justify-between gap-1.5 bg-white">
                <div>
                  <h4
                    className="text-[11px] font-bold text-slate-800 line-clamp-1 cursor-pointer hover:text-indigo-600 transition"
                    title={item.product_title || item.name}
                    onClick={() => setSelectedVideo(item)}
                  >
                    {item.product_title || item.name}
                  </h4>
                  <div className="text-[9px] text-slate-400 mt-0.5 font-mono truncate">
                    {new Date(
                      (item.created_at || item.modified || Date.now() / 1000) * 1000
                    ).toLocaleDateString("vi-VN", {
                      day: "2-digit",
                      month: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </div>
                </div>

                {/* 2 Clear, Spacious Actions: Finder | Tải về */}
                <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      handleRevealFinder(item.name)
                    }}
                    className="h-7 rounded-lg border border-amber-200/90 bg-amber-50/70 hover:bg-amber-100 active:scale-95 text-[11px] font-semibold text-amber-900 flex items-center justify-center gap-1.5 transition shadow-2xs hover:border-amber-300 cursor-pointer"
                    title="Mở vị trí và chọn đúng file này trong Finder"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    <span>Finder</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      handleSaveSingle(item.name)
                    }}
                    className="h-7 rounded-lg border border-emerald-200 bg-emerald-50/80 hover:bg-emerald-100 active:scale-95 text-[11px] font-semibold text-emerald-900 flex items-center justify-center gap-1.5 transition shadow-2xs hover:border-emerald-300 cursor-pointer"
                    title="Chọn thư mục trên máy để tải video về"
                  >
                    <Download className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>Tải về</span>
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Video Player Modal Dialog - Safe, Escapable & Native */}
      <Dialog
        open={isActive && !!selectedVideo}
        onOpenChange={(open) => {
          if (!open) setSelectedVideo(null)
        }}
      >
        <DialogContent
          hideCloseButton={true}
          className="max-w-2xl p-0 overflow-hidden bg-slate-950 border-slate-800 text-white rounded-2xl shadow-2xl"
          onPointerDownOutside={() => setSelectedVideo(null)}
          onEscapeKeyDown={() => setSelectedVideo(null)}
        >
          {/* High-Contrast Header with Dedicated Single Close Button */}
          <DialogHeader className="px-4 py-3 border-b border-slate-800/80 bg-slate-900/95 flex flex-row items-center justify-between gap-3 space-y-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/30 text-[10px] font-bold shrink-0">
                9:16 Video
              </Badge>
              <DialogTitle className="text-xs font-bold truncate text-slate-100">
                {selectedVideo?.product_title || selectedVideo?.name}
              </DialogTitle>
            </div>

            <button
              type="button"
              onClick={() => setSelectedVideo(null)}
              className="h-8 w-8 rounded-full bg-slate-800 hover:bg-slate-700 active:bg-rose-600 text-slate-300 hover:text-white flex items-center justify-center border border-slate-700/80 transition shadow-xs shrink-0 cursor-pointer"
              title="Đóng (phím ESC)"
            >
              <X className="h-4 w-4" />
            </button>
          </DialogHeader>

          {/* Video Player Canvas */}
          <div className="flex items-center justify-center bg-black max-h-[72vh] p-2">
            {selectedVideo?.type === "video" ? (
              <video
                ref={videoRef}
                src={selectedMedia?.url}
                poster={selectedMedia?.thumbnail_url}
                onError={renewPreview}
                controls
                autoPlay
                className="max-h-[68vh] w-auto max-w-full rounded-lg shadow-inner"
              />
            ) : (
              <img
                src={selectedMedia?.url}
                onError={renewPreview}
                alt="preview"
                className="max-h-[68vh] w-auto max-w-full object-contain rounded-lg"
              />
            )}
          </div>

          {/* Footer with Clear Native Save & Finder Actions */}
          <div className="px-4 py-3 bg-slate-900/95 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800">
            <span className="text-[11px] text-slate-400 font-mono">
              {(selectedVideo?.size ? selectedVideo.size / 1024 / 1024 : 0).toFixed(1)} MB • Chuẩn 9:16 Reels / TikTok
            </span>

            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => selectedVideo && handleRevealFinder(selectedVideo.name)}
                className="h-8 text-xs border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 hover:text-amber-200 gap-1.5 font-semibold cursor-pointer"
                title="Mở thư mục chứa video và đánh dấu file trong Finder"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                <span>Hiện Trong Finder</span>
              </Button>

              <Button
                size="sm"
                onClick={() => selectedVideo && handleSaveSingle(selectedVideo.name)}
                className="h-8 text-xs bg-emerald-600 hover:bg-emerald-500 text-white gap-1.5 font-semibold shadow-xs cursor-pointer"
                title="Chọn thư mục trên máy để tải video về"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải Về Máy...</span>
              </Button>

              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSelectedVideo(null)}
                className="h-8 text-xs text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                Đóng
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
