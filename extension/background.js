/* The queue is durable across Manifest V3 worker restarts. */
const QUEUE_KEY = "saveQueue";
const REFRESH_ALARM = "timeread-refresh";
let storageWork = Promise.resolve();
const inFlight = new Map();

chrome.runtime.onInstalled.addListener(() => {
    for (const [id, title, context] of [
        ["timeread-save-link", "Save to TimeRead", "link"],
        ["timeread-save-page", "Save this page to TimeRead", "page"],
    ]) {
        chrome.contextMenus.create({ id, title, contexts: [context] });
    }
    chrome.alarms.create("twitter-bookmark-sync", { periodInMinutes: 60 });
    void refresh();
});
chrome.runtime.onStartup.addListener(() => { void refresh(); });

chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === "timeread-save-link") void save(info.linkUrl, info.selectionText);
    if (info.menuItemId === "timeread-save-page") void save(tab?.url, tab?.title);
});
chrome.alarms.onAlarm.addListener(({ name }) => {
    if (name === REFRESH_ALARM) void refresh();
    if (name === "twitter-bookmark-sync") void autoSyncTwitterBookmarks();
});

async function autoSyncTwitterBookmarks() {
    const { apiUrl, token, twitterAutoSync } = await settings();
    if (!twitterAutoSync || !apiUrl || !token) return;
    const [tab] = await chrome.tabs.query({
        url: ["*://twitter.com/i/bookmarks*", "*://x.com/i/bookmarks*"],
    });
    if (tab?.id) await chrome.tabs.sendMessage(tab.id, { type: "AUTO_IMPORT" }).catch(() => {});
}

function settings() {
    return chrome.storage.local.get(["apiUrl", "token", "twitterAutoSync"]);
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
    const actions = {
        SAVE_URL: () => save(request.url, request.title),
        GET_QUEUE: async () => ({ queue: await getQueue() }),
        RETRY_ITEM: () => retry(request.itemId),
        CLEAR_DONE: () => updateQueue((items) => items.filter((item) => item.status !== "done")),
    };
    const action = Object.hasOwn(actions, request.type) && actions[request.type];
    if (!action) return;
    if (request.type !== "SAVE_URL" && sender.tab) return;
    Promise.resolve().then(action).then(respond, (error) => respond({ success: false, error: error.message }));
    return true;
});

async function getQueue() {
    const data = await chrome.storage.local.get(QUEUE_KEY);
    return data[QUEUE_KEY] || [];
}

function updateQueue(update) {
    const next = storageWork.then(async () => {
        const previous = await getQueue();
        const items = update(previous);
        try {
            await chrome.storage.local.set({ [QUEUE_KEY]: items });
        } catch (error) {
            if (!error.message.includes("QUOTA")) throw error;
            const active = items.filter((item) => item.status !== "done");
            await chrome.storage.local.set({ [QUEUE_KEY]: active });
        }
        updateBadge(items);
    });
    storageWork = next.catch(console.error);
    return next;
}

function updateItem(id, data) {
    return updateQueue((items) => items.map((item) => item.id === id ? { ...item, ...data } : item));
}

function updateBadge(items) {
    const failures = items.filter((item) => item.status === "failed").length;
    const pending = items.filter((item) => ["pending", "processing"].includes(item.status)).length;
    chrome.action.setBadgeText({ text: failures || pending ? String(failures || pending) : "" });
    if (failures || pending) chrome.action.setBadgeBackgroundColor({ color: failures ? "#f44336" : "#ff9800" });
}

async function api(path, options, config) {
    const headers = { Authorization: `Bearer ${config.token}`, ...options?.headers };
    const response = await fetch(`${config.apiUrl.replace(/\/$/, "")}/api${path}`, {
        ...options, headers, signal: AbortSignal.timeout(10_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.status) {
        const error = new Error(typeof data.detail === "string" ? data.detail : `TimeRead returned ${response.status}`);
        error.status = response.ok ? 422 : response.status;
        throw error;
    }
    return data;
}

function refreshItem(item, config) {
    if (inFlight.has(item.id)) return inFlight.get(item.id);
    const request = (async () => {
        try {
            const result = item.status === "pending"
                ? await api("/ingest", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ url: item.url, title: item.title }),
                }, config)
                : await api(`/content/${item.contentId || item.id}/status`, {}, config);
            const ready = result.status === "ready";
            const failed = result.status === "failed";
            const error = failed ? (result.error_message || "Could not prepare this read.") : undefined;
            await updateItem(item.id, {
                contentId: result.content_id || item.contentId,
                status: ready ? "done" : failed ? "failed" : "processing",
                title: result.title || item.title,
                estimatedTime: result.estimated_time,
                error,
            });
            return { success: !failed, error };
        } catch (error) {
            if ([400, 401, 403, 404, 422].includes(error.status)) {
                await updateItem(item.id, { status: "failed", error: error.message });
                return { success: false, error: error.message };
            }
            return { success: true, queued: true };
        }
    })().finally(() => inFlight.delete(item.id));
    inFlight.set(item.id, request);
    return request;
}

async function refresh() {
    try {
        if (!await chrome.alarms.get(REFRESH_ALARM)) {
            await chrome.alarms.create(REFRESH_ALARM, { periodInMinutes: 0.5 });
        }
        const config = await settings();
        const queue = await getQueue();
        updateBadge(queue);
        if (!config.apiUrl || !config.token) return;
        const active = queue.filter((item) => ["pending", "processing"].includes(item.status));
        for (const item of active) {
            await refreshItem(item, config);
        }
    } catch (error) {
        console.error("Could not refresh the TimeRead queue", error);
    }
}

async function save(url, title) {
    try {
        const parsed = new URL(url);
        if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
        url = parsed.href;
    } catch {
        return { success: false, error: "Open a web article before saving." };
    }
    const config = await settings();
    if (!config.apiUrl || !config.token) return { success: false, error: "Set your TimeRead URL and capture token in Settings." };
    let entry;
    await updateQueue((items) => {
        entry = items.find((item) => item.url === url && ["pending", "processing"].includes(item.status));
        if (entry) return items;
        entry = { id: crypto.randomUUID(), url, title: title || url, status: "pending", savedAt: Date.now() };
        return [...items.filter((item) => item.url !== url), entry];
    });
    if (!await chrome.alarms.get(REFRESH_ALARM)) {
        await chrome.alarms.create(REFRESH_ALARM, { periodInMinutes: 0.5 });
    }
    return refreshItem(entry, config);
}

async function retry(itemId) {
    const item = (await getQueue()).find((current) => current.id === itemId);
    if (!item) return { success: false, error: "Item not found." };
    return save(item.url, item.title);
}
