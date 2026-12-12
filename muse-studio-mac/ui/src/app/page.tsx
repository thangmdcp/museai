"use client"

import React, { useState, useEffect, useRef, useLayoutEffect, useSyncExternalStore } from "react"
import { Sidebar } from "@/components/Sidebar"
import { Header } from "@/components/Header"
import { TabStudio } from "@/components/tabs/TabStudio"
import { TabFindProducts } from "@/components/tabs/TabFindProducts"
import { TabCompleted } from "@/components/tabs/TabCompleted"
import { TabKOL } from "@/components/tabs/TabKOL"
import { TabAccounts } from "@/components/tabs/TabAccounts"
import { TabLogs } from "@/components/tabs/TabLogs"
import { api, Account, Task, ProxyItem, BatchRow, kolLibrarySession, mediaLibrarySession } from "@/lib/api"
import type { ImportedShopeeProduct } from "@/lib/studio-session"

const EMPTY_MEDIA: NonNullable<ReturnType<typeof mediaLibrarySession.getSnapshot>["data"]> = []

export default function Home() {
  const [currentTab, setCurrentTab] = useState("studio")
  const [visitedTabs, setVisitedTabs] = useState<string[]>(["studio"])
  const mainRef = useRef<HTMLElement>(null)
  const scrollPositions = useRef<Record<string, number>>({})

  useEffect(() => {
    try {
      const saved = localStorage.getItem("muse_active_tab")
      if (saved) {
        setCurrentTab(saved)
        setVisitedTabs(tabs => tabs.includes(saved) ? tabs : [...tabs, saved])
      }
    } catch {}
  }, [])

  const handleTabChange = (tab: string) => {
    if (mainRef.current) scrollPositions.current[currentTab] = mainRef.current.scrollTop
    setCurrentTab(tab)
    setVisitedTabs(tabs => tabs.includes(tab) ? tabs : [...tabs, tab])
    try {
      localStorage.setItem("muse_active_tab", tab)
    } catch {}
  }
  const [accounts, setAccounts] = useState<Account[]>([])
  const [proxies, setProxies] = useState<ProxyItem[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const mediaSnapshot = useSyncExternalStore(mediaLibrarySession.subscribe, mediaLibrarySession.getSnapshot, mediaLibrarySession.getSnapshot)
  const kolSnapshot = useSyncExternalStore(kolLibrarySession.subscribe, kolLibrarySession.getSnapshot, kolLibrarySession.getSnapshot)
  const mediaList = mediaSnapshot.data || EMPTY_MEDIA
  const kolCount = kolSnapshot.data?.kols.length || 0
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [studioRows, setStudioRows] = useState<BatchRow[]>([])
  const [importedBatchRequest, setImportedBatchRequest] = useState<{
    id: number
    items: ImportedShopeeProduct[]
    videoCount: number
  } | null>(null)
  const [studioRenderAction, setStudioRenderAction] = useState<{
    startRender: () => void
    videoCount: number
    isRendering: boolean
  } | null>(null)

  // Real-time metrics
  const runningTasksCount = tasks.filter((t) => !t.internal_parent && (t.status === "running" || t.status === "recovering")).length
  const queuedTasksCount = tasks.filter((t) => !t.internal_parent && t.status === "queued").length
  const completedTasksCount = tasks.filter((t) => !t.internal_parent && (t.status === "completed" || t.status === "succeeded")).length
  const activeAccountsCount = accounts.filter((a) => a.status !== "disabled").length

  const refreshSig = useRef({ accounts: "", proxies: "", tasks: "" })
  const refreshData = async () => {
    try {
      const [accs, prxs, tsks] = await Promise.all([
        api.getAccounts().catch(() => []),
        api.getProxies().catch(() => []),
        api.getTasks(100).catch(() => []),
        api.getMedia().catch(() => undefined),
        api.getChromeStatus().catch(() => undefined),
      ])
      const accSig = JSON.stringify(accs)
      if (accSig !== refreshSig.current.accounts) {
        refreshSig.current.accounts = accSig
        setAccounts(accs)
      }
      const prxSig = JSON.stringify(prxs)
      if (prxSig !== refreshSig.current.proxies) {
        refreshSig.current.proxies = prxSig
        setProxies(prxs)
      }
      const tskSig = JSON.stringify(tsks.map(t => [t.id, t.status, t.progress, t.internal_parent]))
      if (tskSig !== refreshSig.current.tasks) {
        refreshSig.current.tasks = tskSig
        setTasks(tsks)
      }
    } catch (err) {
      console.error("Lỗi cập nhật dữ liệu:", err)
    }
  }

  const refreshLibraryCount = async () => {
    try {
      await api.getKolLibrary()
    } catch { /* Keep the last known library count on a read failure. */ }
  }

  useEffect(() => {
    if (currentTab === "kols") void refreshLibraryCount()
  }, [currentTab])

  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = scrollPositions.current[currentTab] || 0
  }, [currentTab])

  useEffect(() => {
    if (typeof window !== "undefined" && (window as any).__TAURI__?.core?.invoke) {
      ;(window as any).__TAURI__.core.invoke("set_zoom", { factor: 0.92 }).catch(() => {})
    }
    refreshData()
    void refreshLibraryCount()
    const timer = setInterval(refreshData, 5000)

    return () => {
      clearInterval(timer)
    }
  }, [])

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await Promise.all([refreshData(), refreshLibraryCount()])
    } finally {
      setTimeout(() => setIsRefreshing(false), 600)
    }
  }

  const handleAddAccount = async () => {
    try {
      await api.browserLogin()
      setTimeout(refreshData, 5000)
    } catch (err) {
      console.error(err)
    }
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 flex h-screen overflow-hidden">
      {/* 1. Left Collapsible Modern Sidebar */}
      <Sidebar
        currentTab={currentTab}
        onTabChange={handleTabChange}
        queuedCount={runningTasksCount + queuedTasksCount}
        completedCount={mediaList.length}
        kolsCount={kolCount}
        accountsCount={activeAccountsCount}
        proxiesCount={proxies.length}
        chromeAlive={true}
      />

      {/* 2. Right Side: Top Action Header + Scrollable Content */}
      <div className="flex-1 flex flex-col h-screen min-w-0 overflow-hidden">
        <Header
          currentTab={currentTab}
          onTabChange={handleTabChange}
          activeAccountsCount={activeAccountsCount}
          runningTasksCount={runningTasksCount}
          completedTasksCount={completedTasksCount}
          completedMediaCount={mediaList.length}
          proxiesCount={proxies.length}
          onRefresh={handleRefresh}
          onAddAccount={handleAddAccount}
          onAddProxy={() => handleTabChange("accounts")}
          isRefreshing={isRefreshing}
          onStartStudioRender={studioRenderAction?.startRender}
          studioActiveCount={studioRenderAction?.videoCount}
          isStudioRendering={studioRenderAction?.isRendering}
        />

        {/* 3. Main Dynamic Content View */}
        <main ref={mainRef} onScroll={event => { scrollPositions.current[currentTab] = event.currentTarget.scrollTop }} className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 flex flex-col gap-4">
          <div hidden={currentTab !== "studio" && currentTab !== "queue"}>
            <TabStudio
              isActive={currentTab === "studio" || currentTab === "queue"}
              accounts={accounts}
              mediaList={mediaList}
              onStartRender={refreshData}
              onTabChange={handleTabChange}
              onRegisterBatchAction={setStudioRenderAction}
              onRowsChange={setStudioRows}
              importedBatchRequest={importedBatchRequest}
            />
          </div>

          {visitedTabs.includes("finder") && (
            <div hidden={currentTab !== "finder"}>
              <TabFindProducts
                existingRows={studioRows}
                onImportProducts={async (items, videoCount) => {
                  setImportedBatchRequest({ id: Date.now(), items, videoCount })
                  handleTabChange("studio")
                }}
              />
            </div>
          )}

          {visitedTabs.includes("completed") && (
            <div hidden={currentTab !== "completed"}>
              <TabCompleted isActive={currentTab === "completed"} />
            </div>
          )}

          {visitedTabs.includes("kols") && (
            <div hidden={currentTab !== "kols"}>
              <TabKOL />
            </div>
          )}

          {currentTab === "accounts" && <TabAccounts />}

          {currentTab === "logs" && <TabLogs />}
        </main>
      </div>
    </div>
  )
}
