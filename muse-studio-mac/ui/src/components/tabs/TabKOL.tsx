"use client"

import React, { useState, useSyncExternalStore } from "react"
import {
  Users2,
  Plus,
  Trash2,
  Check,
  Sparkles,
  Upload,
  UserCheck,
  Shield,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Mic,
} from "lucide-react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { api, KolItem, kolLibrarySession } from "@/lib/api"

const EMPTY_KOLS: KolItem[] = []

export const TabKOL: React.FC = () => {
  const library = useSyncExternalStore(kolLibrarySession.subscribe, kolLibrarySession.getSnapshot, kolLibrarySession.getSnapshot)
  const kolList = library.data?.kols || EMPTY_KOLS
  const activeKolId = library.data?.active_id || kolList[0]?.id || ""
  const [isSaving, setIsSaving] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [message, setMessage] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState("")

  const saveLibrary = async (kols: KolItem[], activeId: string) => {
    setIsSaving(true)
    try {
      await api.saveKolLibrary(kols, activeId)
    } catch (error: any) {
      setMessage(`Không lưu được thư viện KOL: ${error.message || error}`)
      throw error
    } finally {
      setIsSaving(false)
    }
  }

  const handleSelectActiveKol = async (kol: KolItem) => {
    if (isSaving || isUploading || !library.data) return
    try {
      await saveLibrary(kolList, kol.id)
      setMessage(`Đã chọn nhân vật "${kol.name}" làm KOL mặc định cho các video!`)
      setTimeout(() => setMessage(""), 3500)
    } catch (e: any) {
      console.error(e)
    }
  }

  const handleUploadKols = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    setIsUploading(true)

    const readers: Promise<KolItem>[] = []
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      readers.push(
        new Promise((resolve) => {
          const reader = new FileReader()
          reader.onload = (ev) => {
            const dataUrl = ev.target?.result as string
            const cleanName = file.name.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " ")
            resolve({
              id: `kol_${Date.now()}_${i}`,
              name: cleanName || `KOL Diễn Viên #${kolList.length + i + 1}`,
              image: dataUrl,
              created_at: Math.floor(Date.now() / 1000),
            })
          }
          reader.readAsDataURL(file)
        })
      )
    }

    Promise.all(readers).then(async (newItems) => {
      const updated = [...newItems, ...kolList]
      const newActive = newItems[0]?.id || activeKolId
      try {
        await saveLibrary(updated, newActive)
        setMessage(`Đã thêm thành công ${newItems.length} nhân vật mới vào kho!`)
        setTimeout(() => setMessage(""), 3500)
      } catch (err: any) {
        console.error(err)
      } finally {
        setIsUploading(false)
        e.target.value = ""
      }
    })
  }

  const handleDeleteKol = async (kolId: string, name: string) => {
    if (!confirm(`Bạn có chắc muốn xoá nhân vật "${name}" khỏi thư viện?`)) return
    const updated = kolList.filter((k) => k.id !== kolId)
    let newActive = activeKolId
    if (activeKolId === kolId) {
      newActive = updated[0]?.id || ""
    }
    try {
      await saveLibrary(updated, newActive)
      setMessage(`Đã xoá nhân vật "${name}"!`)
      setTimeout(() => setMessage(""), 3000)
    } catch (e: any) {
      console.error(e)
    }
  }

  const handleUploadVoiceSample = (kolId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = async (ev) => {
      const dataUrl = ev.target?.result as string
      const updated = kolList.map((k) =>
        k.id === kolId ? { ...k, voiceSample: dataUrl } : k
      )
      try {
        await saveLibrary(updated, activeKolId)
        setMessage(`Đã lưu mẫu giọng F5-TTS thành công cho nhân vật!`)
        setTimeout(() => setMessage(""), 3500)
      } catch (err: any) {
        console.error(err)
      }
    }
    reader.readAsDataURL(file)
  }

  const handleRemoveVoiceSample = async (kolId: string) => {
    const updated = kolList.map((k) =>
      k.id === kolId ? { ...k, voiceSample: undefined } : k
    )
    try {
      await saveLibrary(updated, activeKolId)
      setMessage(`Đã xóa mẫu giọng của nhân vật!`)
      setTimeout(() => setMessage(""), 3500)
    } catch (err: any) {
      console.error(err)
    }
  }

  const handleSaveRename = async (kolId: string) => {
    if (!editName.trim()) return
    const updated = kolList.map((k) => (k.id === kolId ? { ...k, name: editName.trim() } : k))
    setEditingId(null)
    try {
      await saveLibrary(updated, activeKolId)
      setMessage("Đã đổi tên nhân vật thành công!")
      setTimeout(() => setMessage(""), 2500)
    } catch (e: any) {
      console.error(e)
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-12">
      {library.error && (
        <div role="alert" className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <span>Không tải được thư viện KOL. {library.error}</span>
          <Button variant="outline" size="sm" disabled={library.refreshing} onClick={() => { void api.getKolLibrary().catch(() => {}) }}>Thử lại</Button>
        </div>
      )}
      <fieldset disabled={!library.data || isSaving || isUploading} className="flex min-w-0 flex-col gap-4 border-0 p-0 m-0">
      {/* Top Header Card */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-white border border-slate-200/90 rounded-xl shadow-2xs">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 font-bold">
            <Users2 className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Thư Viện KOL & Diễn Viên AI ({library.data ? kolList.length : library.error ? "—" : "Đang tải"})
            </h3>
            <p className="text-[11px] text-slate-500">
              Kho ảnh khuôn mặt diễn viên được lưu trữ vĩnh viễn trên máy Mac — Khoá khuôn mặt nhất quán xuyên suốt mọi video
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {message && (
            <span className="text-xs text-indigo-600 font-semibold bg-indigo-50 px-2.5 py-1 rounded-md animate-in fade-in">
              {message}
            </span>
          )}

          <label className="cursor-pointer">
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleUploadKols}
            />
            <Button
              type="button"
              size="sm"
              disabled={isUploading}
              className="h-8 gap-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm"
              asChild
            >
              <span>
                <Plus className="h-3.5 w-3.5" />
                <span>+ Thêm Ảnh KOL Mới</span>
              </span>
            </Button>
          </label>
        </div>
      </div>

      {/* Grid of KOL Cards */}
      {!library.data ? (
        <div role="status" aria-busy={!library.error} className="grid min-h-64 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
          <span className="sr-only">{library.error ? "Chưa tải được thư viện KOL" : "Đang tải thư viện KOL…"}</span>
          {Array.from({ length: 6 }, (_, index) => <div key={index} className="aspect-[3/4] rounded-xl border border-slate-200 bg-slate-100" />)}
        </div>
      ) : kolList.length === 0 ? (
        <Card className="py-20 text-center flex flex-col items-center justify-center bg-white border-slate-200/90">
          <div className="h-14 w-14 rounded-full bg-indigo-50 flex items-center justify-center text-indigo-400 mb-3">
            <Users2 className="h-7 w-7" />
          </div>
          <p className="text-sm font-semibold text-slate-800">Chưa có ảnh KOL nào trong thư viện</p>
          <p className="text-xs text-slate-400 mt-1 max-w-md">
            Bấm nút "+ Thêm Ảnh KOL Mới" ở trên để tải ảnh mẫu người thật / diễn viên lên. Hệ thống sẽ lưu vĩnh viễn và tự động khoá khuôn mặt khi render video.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
          {kolList.map((kol) => {
            const isSelected = activeKolId === kol.id
            return (
              <Card
                key={kol.id}
                className={`group overflow-hidden bg-white border transition-all duration-200 shadow-2xs hover:shadow-xs flex flex-col ${
                  isSelected
                    ? "border-indigo-500 ring-2 ring-indigo-500/20 shadow-indigo-100"
                    : "border-slate-200/90 hover:border-indigo-200"
                }`}
              >
                {/* Visual Avatar Preview */}
                <div
                  onClick={() => handleSelectActiveKol(kol)}
                  className="relative aspect-square bg-slate-100 overflow-hidden cursor-pointer"
                >
                  <img
                    src={kol.image}
                    alt={kol.name}
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />

                  {/* Active Badge */}
                  {isSelected && (
                    <div className="absolute top-2 left-2 z-10 flex items-center gap-1 bg-indigo-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-md">
                      <Check className="h-3 w-3 stroke-[3]" />
                      <span>Đang chọn</span>
                    </div>
                  )}

                  {/* Hover Overlay to Select */}
                  <div
                    className={`absolute inset-0 bg-indigo-900/40 backdrop-blur-2xs transition-opacity flex items-center justify-center ${
                      isSelected ? "opacity-0" : "opacity-0 group-hover:opacity-100"
                    }`}
                  >
                    <span className="bg-white text-indigo-700 text-xs font-bold px-3 py-1 rounded-full shadow-md">
                      Chọn KOL Này
                    </span>
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-2.5 flex flex-col gap-1.5 flex-1 justify-between">
                  <div>
                    {editingId === kol.id ? (
                      <div className="flex items-center gap-1">
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="h-6 text-xs px-1.5 py-0"
                          autoFocus
                          onKeyDown={(e) => e.key === "Enter" && handleSaveRename(kol.id)}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleSaveRename(kol.id)}
                          className="h-6 px-1.5 text-xs text-emerald-600"
                        >
                          ✓
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="font-bold text-xs text-slate-900 truncate cursor-pointer hover:text-indigo-600"
                          title="Click để đổi tên"
                          onClick={() => {
                            setEditingId(kol.id)
                            setEditName(kol.name)
                          }}
                        >
                          {kol.name}
                        </span>
                      </div>
                    )}
                    <span className="text-[10px] text-slate-400">
                      Khoá khuôn mặt xuyên suốt video
                    </span>
                  </div>

                  {/* Voice Sample for F5-TTS Cloning */}
                  <div className="flex items-center justify-between gap-1 py-1 px-1.5 rounded-md bg-slate-50 border border-slate-100 text-[10px]">
                    {kol.voiceSample ? (
                      <div className="flex items-center justify-between w-full">
                        <span className="flex items-center gap-1 text-emerald-700 font-bold">
                          <Mic className="h-3 w-3 text-emerald-600" />
                          <span>Giọng F5-TTS ✓</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveVoiceSample(kol.id)}
                          className="text-slate-400 hover:text-rose-600 text-[9px] font-bold px-1"
                          title="Xóa mẫu giọng này"
                        >
                          Xóa
                        </button>
                      </div>
                    ) : (
                      <label className="flex items-center justify-between w-full cursor-pointer hover:text-indigo-600 text-slate-500 font-medium">
                        <input
                          type="file"
                          accept="audio/*,.wav,.mp3,.m4a"
                          className="hidden"
                          onChange={(e) => handleUploadVoiceSample(kol.id, e)}
                        />
                        <span className="flex items-center gap-1">
                          <Mic className="h-3 w-3 text-slate-400" />
                          <span>+ Mẫu giọng (3s)</span>
                        </span>
                      </label>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-slate-100 gap-1">
                    <button
                      type="button"
                      onClick={() => handleSelectActiveKol(kol)}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded transition ${
                        isSelected
                          ? "bg-indigo-50 text-indigo-700 font-extrabold"
                          : "text-slate-500 hover:text-indigo-600 hover:bg-slate-50"
                      }`}
                    >
                      {isSelected ? "✓ Mặc định" : "Chọn mặc định"}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteKol(kol.id, kol.name)}
                      className="text-slate-400 hover:text-rose-600 p-1 rounded hover:bg-rose-50 transition"
                      title="Xoá nhân vật này"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}
      </fieldset>
    </div>
  )
}
