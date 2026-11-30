/* Deskline 20261129.13 */
const PAGE_VERSION = "20261129.13";
const STORAGE_KEY = "deskline.v1";
const DESKS_KEY = "deskline.desks";
const MEMORY_KEY = "deskline.memory";
const REVIEW_GAPS = [1, 2, 4, 7, 15, 30];

const INKS = ["", "#f4efe6", "#1c1915", "#e0a15a", "#e07a5f", "#8fbf9f", "#7eb6d6", "#e3b4d0"];
const MARKS = ["", "rgba(224,161,90,0.35)", "rgba(224,122,95,0.35)", "rgba(126,182,214,0.38)", "rgba(143,191,159,0.38)", "rgba(0,0,0,0.35)"];
const SIZES = [18, 24, 32, 44, 60];

const board = document.getElementById("board");
const scaler = document.getElementById("scaler");
const stage = document.getElementById("stage");
const placeholder = document.getElementById("placeholder");
const toastEl = document.getElementById("toast");
const metaEl = document.getElementById("meta");
const applyBtn = document.getElementById("apply");
const bgCaption = document.getElementById("bgCaption");
const bgPrev = document.getElementById("bgPrev");
const bgNext = document.getElementById("bgNext");

let screenW = 1920;
let screenH = 1080;
let sizeKey = "1920x1080";
const SIZE_PRESETS = [
  { key: "1280x800", w: 1280, h: 800 },
  { key: "1440x900", w: 1440, h: 900 },
  { key: "1920x1080", w: 1920, h: 1080 },
  { key: "2560x1440", w: 2560, h: 1440 },
];

let backgrounds = [];
let bgIndex = 0;
let bgId = "";
let defaultInk = "#f4efe6";
let lang = localStorage.getItem("deskline.lang") === "en" ? "en" : "zh";
let WORD_JUNIOR = [];
let WORD_SENIOR = [];
let WORD_INDEX = new Map();
let lastCardWord = "";
let selected = null;
let savedRange = null;
let toastTimer = 0;
let saveTimer = 0;
let gesture = null;
const imageCache = new Map();
let desks = { current: "home", items: [] };
let memory = new Map();
let undoStack = [];
let restoring = false;
let customBgUrl = "";

function toast(message, ms = 3400) {
  toastEl.hidden = false;
  toastEl.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, ms);
}

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 180);
}

function serialize() {
  return {
    v: 1,
    bg: bgId,
    notes: [...board.querySelectorAll(".note")].map((note) => {
      const body = note.querySelector(".note-body");
      return {
        x: Number(note.dataset.x),
        y: Number(note.dataset.y),
        w: Number(note.dataset.w),
        html: body.innerHTML,
        style: body.getAttribute("style") || "",
        accent: note.dataset.accent || "",
        plate: note.dataset.plate || "",
        align: note.dataset.align || "",
      };
    }),
  };
}

function save() {
  if (restoring) return;
  const snap = serialize();
  const desk = currentDesk();
  if (desk) {
    desk.bg = snap.bg;
    desk.notes = snap.notes;
  }
  try {
    localStorage.setItem(DESKS_KEY, JSON.stringify(desks));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
  } catch (err) {
    console.warn(err);
  }
  recordBoard();
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.notes)) return null;
    return data;
  } catch {
    return null;
  }
}

function currentDesk() {
  return desks.items.find((item) => item.id === desks.current) || desks.items[0] || null;
}

function loadDesks() {
  try {
    const data = JSON.parse(localStorage.getItem(DESKS_KEY) || "null");
    if (data && Array.isArray(data.items) && data.items.length && data.items.every((item) => item && item.id && Array.isArray(item.notes))) {
      desks = { current: data.current || data.items[0].id, items: data.items };
      if (!desks.items.some((item) => item.id === desks.current)) desks.current = desks.items[0].id;
      const home = desks.items.find((item) => item.id === "home" || item.name === "我的桌面");
      if (home) desks.current = home.id;
      return;
    }
  } catch {
    /* fall through to the older single board */
  }
  const legacy = loadState();
  desks = {
    current: "home",
    items: [{
      id: "home",
      name: "我的桌面",
      bg: (legacy && legacy.bg) || "",
      notes: legacy ? legacy.notes : null,
    }],
  };
}

function dayStamp(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function shiftDay(stamp, days) {
  const [year, month, day] = stamp.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return dayStamp(date);
}

function daysBetween(from, to) {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000);
}

function shortDay(stamp) {
  const [, month, day] = stamp.split("-");
  return lang === "en" ? `${Number(month)}/${Number(day)}` : `${Number(month)}月${Number(day)}日`;
}

function loadMemory() {
  memory = new Map();
  try {
    const data = JSON.parse(localStorage.getItem(MEMORY_KEY) || "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    for (const [word, rec] of Object.entries(data)) {
      if (!rec || typeof rec.first !== "string" || typeof rec.last !== "string" || typeof rec.due !== "string") continue;
      memory.set(String(word).toLowerCase(), {
        first: rec.first,
        last: rec.last,
        reps: Math.max(1, Number(rec.reps) || 1),
        due: rec.due,
      });
    }
  } catch {
    memory = new Map();
  }
}

function saveMemory() {
  const data = {};
  for (const [word, rec] of memory) data[word] = rec;
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(data));
  } catch (err) {
    console.warn(err);
  }
}

function touchWord(word) {
  const key = String(word || "").trim().toLowerCase();
  if (!key || !WORD_INDEX.has(key)) return false;
  const today = dayStamp();
  const rec = memory.get(key);
  if (!rec) {
    memory.set(key, { first: today, last: today, reps: 1, due: shiftDay(today, REVIEW_GAPS[0]) });
    return true;
  }
  if (rec.last === today) return false;
  rec.last = today;
  rec.reps += 1;
  const gap = REVIEW_GAPS[Math.min(rec.reps - 1, REVIEW_GAPS.length - 1)];
  rec.due = shiftDay(today, gap);
  return true;
}

function boardWords() {
  return new Set(
    [...board.querySelectorAll(".note[data-word]")].map((note) => note.dataset.word),
  );
}

function recordBoard() {
  if (restoring || !WORD_INDEX.size) return;
  let changed = false;
  for (const word of boardWords()) {
    if (touchWord(word)) changed = true;
  }
  if (changed) saveMemory();
  renderReview();
}

function dueCards(skip) {
  const today = dayStamp();
  const cards = [];
  for (const [word, rec] of memory) {
    if (rec.due > today || (skip && skip.has(word))) continue;
    const card = cardByWord(word);
    if (card) cards.push({ card, due: rec.due });
  }
  cards.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : String(a.card[0]).localeCompare(String(b.card[0]))));
  return cards.map((item) => item.card);
}

function pushUndo() {
  if (restoring) return;
  undoStack.push(JSON.stringify(serialize()));
  if (undoStack.length > 30) undoStack.shift();
}

function undo() {
  const raw = undoStack.pop();
  if (!raw) return;
  const data = JSON.parse(raw);
  restoring = true;
  clearNotes();
  (data.notes || []).forEach((note) => createNote(note, true));
  restoring = false;
  if (data.bg && data.bg !== bgId) applyBackgroundFile(data.bg, true);
  save();
  syncEmpty();
}

function closePops(except) {
  for (const id of ["screenMenu", "langMenu", "wordHits"]) {
    if (id === except) continue;
    const menu = document.getElementById(id);
    if (menu) menu.hidden = true;
  }
  document.getElementById("screenSize").setAttribute("aria-expanded", except === "screenMenu" ? "true" : "false");
  document.getElementById("lang").setAttribute("aria-expanded", except === "langMenu" ? "true" : "false");
}

function openPop(menu, anchor) {
  closePops(menu.id);
  if (menu.parentElement !== document.body) document.body.appendChild(menu);
  menu.hidden = false;
  const rect = anchor.getBoundingClientRect();
  const width = Math.max(rect.width, 160);
  let left = rect.left;
  if (left + width > window.innerWidth - 12) left = window.innerWidth - 12 - width;
  menu.style.top = `${Math.round(rect.bottom + 6)}px`;
  menu.style.left = `${Math.round(Math.max(8, left))}px`;
  menu.style.width = `${Math.round(width)}px`;
  if (menu.id === "screenMenu") document.getElementById("screenSize").setAttribute("aria-expanded", "true");
  if (menu.id === "langMenu") document.getElementById("lang").setAttribute("aria-expanded", "true");
}

const STR = {
  zh: {
    title: "Deskline · 英语壁纸",
    meta: "屏幕 {w} × {h} · 壁纸 {pw} × {ph} · 已保存在这台电脑上",
    addJunior: "初中",
    addSenior: "高中",
    custom: "自定义",
    addText: "文本",
    addLine: "句子",
    preview: "预览",
    previewExit: "退出预览",
    download: "下载换屏小助手",
    apply: "更换屏幕",
    applyTitle: "交给本机助手设为桌面（⌘↩）",
    helperDownMac: "已下载。解压后双击 Start.command，它会在后台运行。然后回到网页点「更换屏幕」。",
    helperDownWin: "已下载。双击 Deskline-Windows.exe，确认后它会在后台运行。若系统拦截，选「更多信息」再运行。然后点「更换屏幕」。",
    helperNeed: "换屏小助手还没在后台运行。下载后打开它，它会留在后台，然后再点「更换屏幕」。",
    helperPromptGo: "下载换屏小助手",
    helperPromptClose: "关闭",
    helperOther: "目前只能在 Mac 和 Windows 上一键更换屏幕。",
    screen: "屏幕设置",
    words: "海外单词",
    text: "文本",
    native: "本机",
    useCustom: "使用",
    addJuniorCount: "初中词",
    addSeniorCount: "高中词",
    badSize: "宽和高请填 640 到 7680 之间的数字。",
    prevBg: "上一张背景",
    nextBg: "下一张背景",
    placeholder: "双击文字开始修改<br />拖动即可摆到任意位置",
    film: "背景",
    format: "文字格式",
    bold: "加粗 ⌘B",
    italic: "斜体 ⌘I",
    underline: "下划线 ⌘U",
    alignLeft: "靠左",
    alignCenter: "居中",
    left: "左",
    center: "中",
    plateBare: "只有文字",
    plateGlass: "半透明卡片",
    platePaper: "纸卡片",
    bare: "无底",
    glass: "玻璃",
    paper: "纸",
    remove: "删除",
    samples: "示例",
    resize: "调整宽度",
    ink: "字色",
    inkClear: "恢复默认字色",
    mark: "底色",
    markClear: "去掉底色",
    size: "调整这一块文字的字号",
    pickNote: "先点一下要编辑的文字",
    pickSize: "先点一下要调整的文字",
    pickDelete: "先点一下要删除的文字",
    samplesBack: "已放回示例。可以直接改成你正在记的词。",
    noManifest: "读不到 backgrounds/manifest.json",
    badManifest: "背景清单格式不对",
    bgBroken: "背景图打不开",
    noBg: "还没有背景",
    noBgDir: "读不到背景目录",
    addBgHint: "把图片放进 backgrounds，并写进 manifest.json。",
    noWords: "词库没有载入",
    noCanvas: "这台浏览器画不出壁纸",
    blobFail: "生成图片失败",
    making: "正在生成…",
    downloadFail: "下载失败",
    applying: "正在更换…",
    helperEmpty: "助手没有返回结果",
    applyFail: "更换失败",
    applied: "已更换屏幕。",
    notReady: "页面没有准备好",
    textSeed: "在这里写一句英语。",
    langBtn: "EN",
    search: "查单词",
    todayFive: "今日 5 词",
    reviewCount: "该复习 {n}",
    reviewEmpty: "今天没有到复习时间的词。屏幕上的词会按 1、2、4、7、15、30 天再出现。",
    reviewNone: "单词放到屏幕上之后，会按遗忘曲线记下来。",
    reviewTitle: "到了该再看一次的单词",
    reviewToday: "今天",
    reviewLate: "过了 {n} 天",
    reviewBack: "{word} 放回屏幕，{due} 再看",
    speak: "读",
    speakTitle: "朗读这张单词卡，再点一次停止",
    swapLine: "换一句",
    swapTitle: "换成另一句例句",
    deskNew: "新建",
    deskRename: "改名",
    deskDefault: "新桌面",
    deskNamePrompt: "这个桌面叫什么？",
    deskRenamePrompt: "改成什么名字？",
    deskAria: "桌面",
    myPhoto: "我的图片",
    addPhoto: "上传图片",
    cornerReplace: "更换图片",
    cornerHint: "上传图片",
    searchMiss: "词库里没有「{q}」",
    searchNear: "没有「{q}」这个词，下面是带它的",
    photoFail: "这张照片没有存下来",
    photoReplace: "双击可换一张",
    pickWord: "先点一下一张单词卡",
    boardFull: "这批词已经在屏幕上了",
    todayPlaced: "今日 {n} 个词已经放上桌面",
    todayMix: "放上 {n} 个词，其中 {m} 个到了复习时间",
    todayQuiet: "今天没有新词要放，也还没到复习时间",
    noSpeech: "这台浏览器读不了单词",
  },
  en: {
    title: "Deskline · English wallpaper",
    meta: "Screen {w} × {h} · Wallpaper {pw} × {ph} · Saved on this computer",
    addJunior: "Junior",
    addSenior: "Senior",
    custom: "Custom",
    addText: "Text",
    addLine: "Sentence",
    preview: "Preview",
    previewExit: "Exit preview",
    download: "Download helper",
    apply: "Change screen",
    applyTitle: "Set the desktop with the local helper (⌘↩)",
    helperDownMac: "Downloaded. Unzip it and double-click Start.command. It keeps running in the background. Then choose Change screen.",
    helperDownWin: "Downloaded. Double-click Deskline-Windows.exe and confirm. It keeps running in the background. If Windows blocks it, choose More info, then Run.",
    helperNeed: "The screen helper is not running in the background. Download it and open it. It stays in the background. Then choose Change screen again.",
    helperPromptGo: "Download helper",
    helperPromptClose: "Close",
    helperOther: "One-click desktop change is available on Mac and Windows.",
    screen: "Screen",
    words: "Overseas words",
    text: "Text",
    native: "This Mac",
    useCustom: "Use",
    addJuniorCount: "Junior words",
    addSeniorCount: "Senior words",
    badSize: "Enter a width and height from 640 to 7680.",
    prevBg: "Previous background",
    nextBg: "Next background",
    placeholder: "Double-click to edit<br />Drag to place it anywhere",
    film: "Backgrounds",
    format: "Formatting",
    bold: "Bold ⌘B",
    italic: "Italic ⌘I",
    underline: "Underline ⌘U",
    alignLeft: "Align left",
    alignCenter: "Center",
    left: "Left",
    center: "Center",
    plateBare: "Text only",
    plateGlass: "Glass card",
    platePaper: "Paper card",
    bare: "None",
    glass: "Glass",
    paper: "Paper",
    remove: "Delete",
    samples: "Samples",
    resize: "Resize width",
    ink: "Text color",
    inkClear: "Default text color",
    mark: "Highlight",
    markClear: "Clear highlight",
    size: "Change the size of this text",
    pickNote: "Select a note first",
    pickSize: "Select a note to resize",
    pickDelete: "Select a note to delete",
    samplesBack: "Samples are back. Change them into words you are learning.",
    noManifest: "Cannot read backgrounds/manifest.json",
    badManifest: "The background list is not valid",
    bgBroken: "Cannot open this background",
    noBg: "No backgrounds yet",
    noBgDir: "Cannot read the background folder",
    addBgHint: "Add images to backgrounds and list them in manifest.json.",
    noWords: "The word list did not load",
    noCanvas: "This browser cannot draw the wallpaper",
    blobFail: "Could not create the image",
    making: "Making…",
    downloadFail: "Download failed",
    applying: "Setting…",
    helperEmpty: "The helper returned nothing",
    applyFail: "Could not change the desktop",
    applied: "The desktop is updated.",
    notReady: "The page is not ready",
    textSeed: "Write an English sentence here.",
    langBtn: "中文",
    search: "Search words",
    todayFive: "Today, 5 words",
    reviewCount: "Review {n}",
    reviewEmpty: "Nothing is due today. Words on the screen return after 1, 2, 4, 7, 15 and 30 days.",
    reviewNone: "Words are remembered from the day they first appear on the screen.",
    reviewTitle: "Words that are due to be seen again",
    reviewToday: "Today",
    reviewLate: "{n} days late",
    reviewBack: "{word} is back on the screen. Next look: {due}",
    speak: "Read",
    speakTitle: "Read this card. Click again to stop.",
    swapLine: "New line",
    swapTitle: "Use another example sentence",
    deskNew: "New",
    deskRename: "Rename",
    deskDefault: "New desk",
    deskNamePrompt: "What should this desk be called?",
    deskRenamePrompt: "Rename this desk",
    deskAria: "Desks",
    myPhoto: "My picture",
    addPhoto: "Upload",
    cornerReplace: "Replace picture",
    cornerHint: "Upload a picture",
    searchMiss: "「{q}」 is not in the word list",
    searchNear: "No word 「{q}」. These mention it",
    photoFail: "This photo could not be saved",
    photoReplace: "Double-click to replace",
    pickWord: "Select a word card first",
    boardFull: "These words are already on the screen",
    todayPlaced: "{n} words are on today's desk",
    todayMix: "{n} words placed, {m} of them were due",
    todayQuiet: "Nothing new to place, and nothing is due yet",
    noSpeech: "This browser cannot read words aloud",
  },
};

function t(key) {
  return (STR[lang] && STR[lang][key]) || STR.zh[key] || key;
}

function tf(key, vars) {
  return t(key).replace(/\{(\w+)\}/g, (_, name) => (vars[name] == null ? "" : String(vars[name])));
}

// Gloss and phonetic fields in words.json are adapted from ECDICT (MIT). See words.LICENSE.
async function loadWords() {
  const response = await fetch(`/words.json?v=${PAGE_VERSION}`, { cache: "no-cache" });
  if (!response.ok) throw new Error(t("noWords"));
  const data = await response.json();
  if (!data || !Array.isArray(data.junior) || !Array.isArray(data.senior)) throw new Error(t("noWords"));
  WORD_JUNIOR = data.junior;
  WORD_SENIOR = data.senior;
  WORD_INDEX = new Map();
  for (const card of [...WORD_JUNIOR, ...WORD_SENIOR]) {
    const key = String(card[0]).toLowerCase();
    if (!WORD_INDEX.has(key)) WORD_INDEX.set(key, card);
  }
}

function escapeHTML(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function glossText(card) {
  const meaning = lang === "en" ? card[4] : card[3];
  return `${card[2]} ${meaning}`.trim();
}

function cardHTML(card) {
  const [word, ipa, , , , ex] = card;
  const ipaHTML = ipa ? `<div class="ipa">${escapeHTML(ipa)}</div>` : "";
  return `<div class="word">${escapeHTML(word)}</div>${ipaHTML}<div class="gloss">${escapeHTML(glossText(card))}</div><div class="ex">${escapeHTML(ex)}</div>`;
}

function cardByWord(word) {
  return WORD_INDEX.get(String(word || "").toLowerCase()) || null;
}

function sampleNotes() {
  const first = cardByWord("conversation");
  const second = cardByWord("permission");
  const notes = [];
  if (first) notes.push({ x: 0.06, y: 0.1, w: 0.4, plate: "glass", size: 28, word: first[0], html: cardHTML(first) });
  if (second) notes.push({ x: 0.54, y: 0.14, w: 0.4, plate: "paper", size: 28, word: second[0], html: cardHTML(second) });
  notes.push({ x: 0.06, y: 0.68, w: 0.46, size: 34, html: sentenceTemplate() });
  return notes;
}

function nextCard(deck) {
  const cards = deck === "senior" ? WORD_SENIOR : WORD_JUNIOR;
  if (!cards.length) return null;
  const used = new Set(
    [...board.querySelectorAll(".note .word")].map((el) => el.textContent.trim().toLowerCase()),
  );
  const pool = cards.filter((card) => {
    const key = String(card[0]).toLowerCase();
    return !used.has(key) && key !== lastCardWord;
  });
  const fallback = pool.length ? pool : cards.filter((card) => !used.has(String(card[0]).toLowerCase()));
  if (!fallback.length) return null;
  const card = fallback[Math.floor(Math.random() * fallback.length)];
  lastCardWord = String(card[0]).toLowerCase();
  return card;
}

function pickFresh(count, skip) {
  const pool = [];
  const seen = new Set();
  for (const card of [...WORD_JUNIOR, ...WORD_SENIOR]) {
    const key = String(card[0]).toLowerCase();
    if (seen.has(key) || (skip && skip.has(key)) || memory.has(key)) continue;
    seen.add(key);
    pool.push(card);
  }
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

function todayFive() {
  if (!WORD_INDEX.size) {
    toast(t("noWords"));
    return;
  }
  const used = boardWords();
  const due = dueCards(used);
  const cards = due.slice(0, 5);
  if (cards.length < 5) cards.push(...pickFresh(5 - cards.length, new Set([...used, ...cards.map((card) => String(card[0]).toLowerCase())])));
  if (!cards.length) {
    toast(memory.size ? t("todayQuiet") : t("boardFull"));
    return;
  }
  pushUndo();
  const spots = [[0.05, 0.08], [0.52, 0.08], [0.05, 0.4], [0.52, 0.4], [0.05, 0.7]];
  const dueCount = Math.min(due.length, cards.length);
  cards.forEach((card, index) => {
    const [x, y] = spots[index];
    createNote({
      x, y, w: 0.42, html: cardHTML(card), word: card[0], size: 26, plate: index % 2 ? "paper" : "glass",
    }, true);
  });
  relaxOverlaps();
  save();
  toast(dueCount ? tf("todayMix", { n: cards.length, m: dueCount }) : tf("todayPlaced", { n: cards.length }));
}

function nextCardPlate() {
  const notes = board.querySelectorAll(".note");
  const last = notes[notes.length - 1];
  return last && last.dataset.plate === "glass" ? "paper" : "glass";
}

function sentenceTemplate() {
  return '<div class="kicker">TO SAY</div><div class="lead">Say it once, in a real sentence.</div>';
}

function loadCanvasSize() {
  try {
    const saved = JSON.parse(localStorage.getItem("deskline.size") || "null");
    if (!saved || saved.key === "native") return;
    const preset = SIZE_PRESETS.find((item) => item.key === saved.key);
    if (preset) {
      screenW = preset.w;
      screenH = preset.h;
      sizeKey = preset.key;
      return;
    }
    const width = Math.round(Number(saved.w));
    const height = Math.round(Number(saved.h));
    if (width >= 640 && height >= 400 && width <= 7680 && height <= 4320) {
      screenW = width;
      screenH = height;
      sizeKey = "custom";
    }
  } catch {
    /* keep 1920×1080 */
  }
}

function setCanvasSize(width, height, key) {
  const w = Math.round(Number(width));
  const h = Math.round(Number(height));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 640 || h < 400 || w > 7680 || h > 4320) {
    toast(t("badSize"));
    return;
  }
  screenW = w;
  screenH = h;
  sizeKey = key || "custom";
  localStorage.setItem("deskline.size", JSON.stringify({ w, h, key: sizeKey }));
  syncSizePicks();
  closePops();
  fit();
}

function syncSizePicks() {
  const trigger = document.getElementById("screenSize");
  trigger.textContent = sizeKey === "custom" ? `${t("custom")}  ${screenW}×${screenH}` : `${screenW}×${screenH}`;
  document.getElementById("screenOptions").querySelectorAll("button").forEach((button) => {
    button.setAttribute("aria-pressed", button.dataset.size === sizeKey ? "true" : "false");
  });
  const custom = document.querySelector('#screenOptions button[data-size="custom"]');
  if (custom) custom.textContent = t("custom");
  document.getElementById("customSize").hidden = sizeKey !== "custom";
  const width = document.getElementById("customW");
  const height = document.getElementById("customH");
  if (width && document.activeElement !== width) width.value = String(screenW);
  if (height && document.activeElement !== height) height.value = String(screenH);
}

function chooseScreenSize(key) {
  if (key === "custom") {
    sizeKey = "custom";
    document.getElementById("customSize").hidden = false;
    syncSizePicks();
    openPop(document.getElementById("screenMenu"), document.getElementById("screenSize"));
    return;
  }
  const preset = SIZE_PRESETS.find((item) => item.key === key);
  if (!preset) return;
  setCanvasSize(preset.w, preset.h, preset.key);
}

function buildScreenPicks() {
  const box = document.getElementById("screenOptions");
  box.replaceChildren();
  for (const preset of SIZE_PRESETS) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.size = preset.key;
    button.textContent = `${preset.w}×${preset.h}`;
    button.addEventListener("click", () => chooseScreenSize(preset.key));
    box.appendChild(button);
  }
  const custom = document.createElement("button");
  custom.type = "button";
  custom.dataset.size = "custom";
  custom.textContent = t("custom");
  custom.addEventListener("click", () => chooseScreenSize("custom"));
  box.appendChild(custom);
  syncSizePicks();
}

function fit() {
  const frame = document.getElementById("stageFit") || stage;
  const style = getComputedStyle(frame);
  const padX = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
  const padY = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
  const availW = Math.max(200, frame.clientWidth - padX);
  const availH = Math.max(160, frame.clientHeight - padY);
  const scale = Math.min(availW / screenW, availH / screenH);
  scaler.style.width = `${screenW * scale}px`;
  scaler.style.height = `${screenH * scale}px`;
  board.style.width = `${screenW}px`;
  board.style.height = `${screenH}px`;
  board.style.transform = `scale(${scale})`;
  layoutAll();
  updateMeta();
}

function updateMeta() {
  const dpr = window.devicePixelRatio || 1;
  metaEl.textContent = tf("meta", {
    w: screenW,
    h: screenH,
    pw: Math.round(screenW * dpr),
    ph: Math.round(screenH * dpr),
  });
}

function layoutAll() {
  board.querySelectorAll(".note").forEach(layoutNote);
}

function layoutNote(note) {
  const bw = board.offsetWidth || screenW;
  const bh = board.offsetHeight || screenH;
  note.style.left = `${Number(note.dataset.x) * bw}px`;
  note.style.top = `${Number(note.dataset.y) * bh}px`;
  note.style.width = `${Number(note.dataset.w) * bw}px`;
}

function commitGeometry(note) {
  const bw = board.offsetWidth || screenW;
  const bh = board.offsetHeight || screenH;
  note.dataset.x = String(parseFloat(note.style.left) / bw);
  note.dataset.y = String(parseFloat(note.style.top) / bh);
  note.dataset.w = String(parseFloat(note.style.width) / bw);
}

function boardScale() {
  const rect = board.getBoundingClientRect();
  return rect.width / (board.offsetWidth || screenW) || 1;
}

function syncEmpty() {
  placeholder.hidden = board.querySelector(".note") !== null;
}

function select(note) {
  const format = document.getElementById("format");
  const wasIdle = format.classList.contains("is-idle");
  if (selected && selected !== note) selected.classList.remove("selected");
  selected = note;
  if (note) {
    note.classList.add("selected");
    board.appendChild(note);
  }
  format.classList.toggle("is-idle", !note);
  syncFormatState();
  if (wasIdle === !note) return;
  requestAnimationFrame(fit);
}

function endEdit() {
  const editing = board.querySelector(".note.editing");
  if (!editing) return;
  editing.classList.remove("editing");
  const body = editing.querySelector(".note-body");
  body.contentEditable = "false";
  save();
}

function beginEdit(note, event) {
  if (board.querySelector(".note.editing") !== note) endEdit();
  select(note);
  note.classList.add("editing");
  const body = note.querySelector(".note-body");
  body.contentEditable = "true";
  body.focus();
  if (event && selectWordAt(body, event.clientX, event.clientY)) return;
  const range = document.createRange();
  range.selectNodeContents(body);
  range.collapse(false);
  const sel = document.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  savedRange = range.cloneRange();
}

function selectWordAt(body, x, y) {
  const range = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
  if (!range) return false;
  const container = range.startContainer;
  if (!body.contains(container)) return false;
  if (container.nodeType === Node.TEXT_NODE) {
    const text = container.nodeValue || "";
    let start = range.startOffset;
    let end = start;
    const isWord = (ch) => /[A-Za-z0-9'’-]/u.test(ch);
    while (start > 0 && isWord(text[start - 1])) start -= 1;
    while (end < text.length && isWord(text[end])) end += 1;
    if (start !== end) {
      range.setStart(container, start);
      range.setEnd(container, end);
    }
  }
  const sel = document.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  savedRange = range.cloneRange();
  return true;
}

function createNote(data, quiet) {
  if (!quiet) pushUndo();
  const note = document.createElement("article");
  note.className = "note";
  note.dataset.x = String(data.x);
  note.dataset.y = String(data.y);
  note.dataset.w = String(data.w);
  if (data.accent) {
    note.dataset.accent = data.accent;
    note.style.setProperty("--accent", data.accent);
  }
  if (data.plate) note.dataset.plate = data.plate;
  else if (data.plate == null && /class="word"/.test(data.html || "")) note.dataset.plate = "glass";
  if (data.align === "center") note.dataset.align = "center";
  note.innerHTML = `
    <div class="handle" aria-hidden="true"><span></span></div>
    <div class="note-body" lang="en" spellcheck="true" contenteditable="false" autocorrect="off" autocapitalize="off"></div>
    <button class="resize" type="button" aria-label="${escapeHTML(t("resize"))}" tabindex="-1"></button>
  `;
  const body = note.querySelector(".note-body");
  body.innerHTML = data.html || `<div>${escapeHTML(t("textSeed"))}</div>`;
  const wordEl = body.querySelector(".word");
  const wordKey = String(data.word || (wordEl ? wordEl.textContent : "")).trim().toLowerCase();
  if (wordKey && WORD_INDEX.has(wordKey)) note.dataset.word = wordKey;
  if (data.style) body.setAttribute("style", data.style);
  if (data.size && !body.style.fontSize) body.style.fontSize = `${data.size}px`;
  if (data.color && !body.style.color) body.style.color = data.color;
  board.appendChild(note);
  bindNote(note);
  layoutNote(note);
  syncEmpty();
  if (!quiet) {
    select(note);
    save();
  }
  return note;
}

function bindNote(note) {
  const body = note.querySelector(".note-body");
  note.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if (event.target.closest(".resize")) {
      startResize(event, note);
      return;
    }
    if (note.classList.contains("editing") && event.target.closest(".note-body")) return;
    startDrag(event, note);
  });
  note.addEventListener("dblclick", (event) => {
    if (event.target.closest(".resize")) return;
    beginEdit(note, event);
  });
  body.addEventListener("input", saveSoon);
  body.addEventListener("paste", onPaste);
}

function startDrag(event, note) {
  endEdit();
  select(note);
  const sc = boardScale();
  gesture = {
    type: "drag",
    note,
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    left: parseFloat(note.style.left) || 0,
    top: parseFloat(note.style.top) || 0,
    scale: sc,
    moved: false,
    before: JSON.stringify(serialize()),
  };
  try { note.setPointerCapture(event.pointerId); } catch { /* synthetic pointers have nothing to capture */ }
}

function startResize(event, note) {
  event.stopPropagation();
  select(note);
  gesture = {
    type: "resize",
    note,
    pointerId: event.pointerId,
    x: event.clientX,
    width: parseFloat(note.style.width) || note.offsetWidth,
    scale: boardScale(),
    before: JSON.stringify(serialize()),
  };
  try { note.setPointerCapture(event.pointerId); } catch { /* synthetic pointers have nothing to capture */ }
}

function onPointerMove(event) {
  if (!gesture || event.pointerId !== gesture.pointerId) return;
  const note = gesture.note;
  if (gesture.type === "drag") {
    const dx = (event.clientX - gesture.x) / gesture.scale;
    const dy = (event.clientY - gesture.y) / gesture.scale;
    if (!gesture.moved && Math.hypot(dx, dy) < 3) return;
    gesture.moved = true;
    note.classList.add("dragging");
    const maxX = board.offsetWidth - 48;
    const maxY = board.offsetHeight - 28;
    const left = Math.min(Math.max(gesture.left + dx, -note.offsetWidth + 64), maxX);
    const top = Math.min(Math.max(gesture.top + dy, 0), maxY);
    note.style.left = `${left}px`;
    note.style.top = `${top}px`;
    return;
  }
  const width = Math.max(160, gesture.width + (event.clientX - gesture.x) / gesture.scale);
  note.style.width = `${Math.min(width, board.offsetWidth)}px`;
}

function onPointerUp(event) {
  if (!gesture || event.pointerId !== gesture.pointerId) return;
  const note = gesture.note;
  note.classList.remove("dragging");
  if (gesture.type === "drag" || gesture.type === "resize") {
    if (gesture.type === "resize" || gesture.moved) {
      if (gesture.before) {
        undoStack.push(gesture.before);
        if (undoStack.length > 30) undoStack.shift();
      }
      commitGeometry(note);
      save();
    }
  }
  gesture = null;
}

function intersects(a, b) {
  return a.left < b.right - 8 && b.left < a.right - 8 && a.top < b.bottom - 8 && b.top < a.bottom - 8;
}

function placeWithoutOverlap(note) {
  const bw = board.offsetWidth || screenW;
  const bh = board.offsetHeight || screenH;
  layoutNote(note);
  const others = [...board.querySelectorAll(".note")]
    .filter((item) => item !== note)
    .map((item) => ({
      left: item.offsetLeft,
      top: item.offsetTop,
      right: item.offsetLeft + item.offsetWidth,
      bottom: item.offsetTop + item.offsetHeight,
    }));
  const width = note.offsetWidth;
  const height = Math.max(note.offsetHeight, 48);
  for (let row = 0; row < 10; row += 1) {
    for (let col = 0; col < 7; col += 1) {
      const left = Math.round((0.05 + (col % 7) * 0.12) * bw);
      const top = Math.round((0.08 + row * 0.09) * bh);
      if (left + width > bw - 16 || top + height > bh - 16) continue;
      const box = { left, top, right: left + width, bottom: top + height };
      if (others.some((other) => intersects(box, other))) continue;
      note.style.left = `${left}px`;
      note.style.top = `${top}px`;
      commitGeometry(note);
      return;
    }
  }
}

function relaxOverlaps() {
  const bh = board.offsetHeight || screenH;
  const notes = [...board.querySelectorAll(".note")];
  for (let pass = 0; pass < notes.length + 2; pass += 1) {
    let moved = false;
    const boxes = notes.map((note) => ({
      note,
      left: note.offsetLeft,
      top: note.offsetTop,
      right: note.offsetLeft + note.offsetWidth,
      bottom: note.offsetTop + note.offsetHeight,
    })).sort((a, b) => a.top - b.top || a.left - b.left);
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = 0; j < i; j += 1) {
        if (!intersects(boxes[j], boxes[i])) continue;
        const height = boxes[i].bottom - boxes[i].top;
        const top = boxes[j].bottom + 24;
        if (top + height > bh - 8) continue;
        boxes[i].note.style.top = `${top}px`;
        commitGeometry(boxes[i].note);
        boxes[i].top = top;
        boxes[i].bottom = top + height;
        moved = true;
      }
    }
    if (!moved) break;
  }
}

function selectedNote() {
  if (selected && selected.isConnected) return selected;
  const editing = board.querySelector(".note.editing");
  return editing || null;
}

function selectionInside(note) {
  const sel = document.getSelection();
  if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
  const body = note.querySelector(".note-body");
  if (!body.contains(sel.anchorNode) || !body.contains(sel.focusNode)) return null;
  return sel;
}

function rememberSelection() {
  const sel = document.getSelection();
  if (!sel || !sel.rangeCount) return;
  const node = sel.anchorNode;
  if (!node) return;
  const el = node.nodeType === 1 ? node : node.parentElement;
  if (el && el.closest(".note-body")) savedRange = sel.getRangeAt(0).cloneRange();
}

function restoreSelection(note) {
  const body = note.querySelector(".note-body");
  body.focus();
  if (!savedRange) return;
  const container = savedRange.commonAncestorContainer;
  const el = container.nodeType === 1 ? container : container.parentElement;
  if (!el || !body.contains(el)) return;
  const sel = document.getSelection();
  sel.removeAllRanges();
  sel.addRange(savedRange);
}

function syncFormatState() {
  const note = selectedNote();
  const body = note ? note.querySelector(".note-body") : null;
  const weight = body ? Number.parseInt(getComputedStyle(body).fontWeight, 10) : 400;
  document.getElementById("bold").setAttribute("aria-pressed", weight >= 600 ? "true" : "false");
  const italic = body ? getComputedStyle(body).fontStyle === "italic" : false;
  document.getElementById("italic").setAttribute("aria-pressed", italic ? "true" : "false");
  const under = body ? getComputedStyle(body).textDecorationLine.includes("underline") : false;
  document.getElementById("underline").setAttribute("aria-pressed", under ? "true" : "false");
  const plate = note ? note.dataset.plate || "" : "";
  document.getElementById("plateBare").setAttribute("aria-pressed", note && !plate ? "true" : "false");
  document.getElementById("plateGlass").setAttribute("aria-pressed", plate === "glass" ? "true" : "false");
  document.getElementById("platePaper").setAttribute("aria-pressed", plate === "paper" ? "true" : "false");
  const centered = note && note.dataset.align === "center";
  document.getElementById("alignLeft").setAttribute("aria-pressed", note && !centered ? "true" : "false");
  document.getElementById("alignCenter").setAttribute("aria-pressed", centered ? "true" : "false");
}

function setPlate(kind) {
  const note = selectedNote();
  if (!note) {
    toast(t("pickNote"));
    return;
  }
  pushUndo();
  if (kind) note.dataset.plate = kind;
  else delete note.dataset.plate;
  syncFormatState();
  saveSoon();
}

function setAlign(align) {
  const note = selectedNote();
  if (!note) {
    toast(t("pickNote"));
    return;
  }
  pushUndo();
  if (align === "center") note.dataset.align = "center";
  else delete note.dataset.align;
  syncFormatState();
  saveSoon();
}

function applyInline(command, value) {
  const note = selectedNote();
  if (!note) {
    toast(t("pickNote"));
    return;
  }
  pushUndo();
  if (note.classList.contains("editing")) {
    restoreSelection(note);
    if (selectionInside(note)) {
      document.execCommand("styleWithCSS", false, true);
      if (command === "foreColor" || command === "hiliteColor") {
        let arg = value;
        if (command === "foreColor" && !arg) arg = defaultInk;
        if (command === "hiliteColor" && !arg) arg = "transparent";
        document.execCommand(command === "hiliteColor" ? "backColor" : "foreColor", false, arg);
      } else {
        document.execCommand(command);
      }
      saveSoon();
      syncFormatState();
      return;
    }
  }
  applyWhole(note, command, value);
}

function applyWhole(note, command, value) {
  const body = note.querySelector(".note-body");
  if (command === "bold") {
    const weight = Number.parseInt(getComputedStyle(body).fontWeight, 10);
    body.style.fontWeight = weight >= 600 ? "400" : "700";
  } else if (command === "italic") {
    body.style.fontStyle = getComputedStyle(body).fontStyle === "italic" ? "normal" : "italic";
  } else if (command === "underline") {
    const on = getComputedStyle(body).textDecorationLine.includes("underline");
    body.style.textDecorationLine = on ? "none" : "underline";
  } else if (command === "foreColor") {
    if (!value) body.style.removeProperty("color");
    else body.style.color = value;
  } else if (command === "hiliteColor") {
    if (!value || value === "transparent") body.style.removeProperty("background-color");
    else body.style.backgroundColor = value;
  }
  saveSoon();
  syncFormatState();
}

function applySize(px) {
  const note = selectedNote();
  if (!note) {
    toast(t("pickSize"));
    return;
  }
  pushUndo();
  note.querySelector(".note-body").style.fontSize = `${px}px`;
  saveSoon();
}

function removeSelected() {
  const note = selectedNote();
  if (!note) {
    toast(t("pickDelete"));
    return;
  }
  pushUndo();
  if (note.classList.contains("editing")) endEdit();
  note.remove();
  selected = null;
  syncEmpty();
  syncFormatState();
  save();
}

function clearNotes() {
  endEdit();
  board.querySelectorAll(".note").forEach((note) => note.remove());
  selected = null;
  syncEmpty();
  syncFormatState();
}

function restoreSamples() {
  pushUndo();
  clearNotes();
  for (const note of sampleNotes()) createNote(note, true);
  fit();
  relaxOverlaps();
  save();
  toast(t("samplesBack"));
}

function onPaste(event) {
  const html = event.clipboardData && event.clipboardData.getData("text/html");
  const text = event.clipboardData && event.clipboardData.getData("text/plain");
  if (!html && !text) return;
  event.preventDefault();
  if (html) document.execCommand("insertHTML", false, sanitize(html));
  else document.execCommand("insertText", false, text);
  saveSoon();
}

function sanitize(html) {
  const allow = new Set(["B", "STRONG", "I", "EM", "U", "SPAN", "BR", "DIV", "P", "FONT"]);
  const doc = new DOMParser().parseFromString(html, "text/html");
  const cleanNode = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.nodeValue);
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const tag = node.tagName;
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "IFRAME") return null;
    if (!allow.has(tag)) {
      const frag = document.createDocumentFragment();
      node.childNodes.forEach((child) => {
        const next = cleanNode(child);
        if (next) frag.appendChild(next);
      });
      return frag;
    }
    const el = document.createElement(tag.toLowerCase());
    const style = node.style;
    if (style) {
      if (style.color) el.style.color = style.color;
      if (style.backgroundColor) el.style.backgroundColor = style.backgroundColor;
      if (style.fontWeight) el.style.fontWeight = style.fontWeight;
      if (style.fontStyle) el.style.fontStyle = style.fontStyle;
      if (style.fontSize) el.style.fontSize = style.fontSize;
      if (style.textDecorationLine) el.style.textDecorationLine = style.textDecorationLine;
    }
    if (tag === "FONT" && node.color) el.style.color = node.color;
    node.childNodes.forEach((child) => {
      const next = cleanNode(child);
      if (next) el.appendChild(next);
    });
    return el;
  };
  const holder = document.createElement("div");
  doc.body.childNodes.forEach((child) => {
    const next = cleanNode(child);
    if (next) holder.appendChild(next);
  });
  return holder.innerHTML;
}

function backgroundURL(file) {
  return `/backgrounds/${encodeURIComponent(file)}`;
}

function backgroundLabel(file) {
  return file.replace(/\.[^.]+$/, "").replace(/^\d+[-_ ]*/, "");
}

function bgLabel(bg) {
  if (!bg) return "";
  if (typeof bg === "string") return backgroundLabel(bg);
  return lang === "en" ? bg.en || bg.zh : bg.zh || bg.en;
}

async function fetchBackgrounds() {
  const response = await fetch(`/backgrounds/manifest.json?v=${PAGE_VERSION}`, { cache: "no-cache" });
  if (!response.ok) throw new Error(t("noManifest"));
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error(t("badManifest"));
  return data.map((item) => {
    if (typeof item === "string") {
      const label = backgroundLabel(item);
      return { file: item, zh: label, en: label };
    }
    if (!item || typeof item.file !== "string" || !item.file || item.file.startsWith(".")) return null;
    return {
      file: item.file,
      zh: item.zh || backgroundLabel(item.file),
      en: item.en || item.zh || backgroundLabel(item.file),
    };
  }).filter(Boolean);
}

function ensureImage(url) {
  const cached = imageCache.get(url);
  if (cached) return cached;
  const pending = new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(t("bgBroken")));
    image.src = url;
  });
  imageCache.set(url, pending);
  return pending;
}

function tuneInk(image) {
  const sample = document.createElement("canvas");
  sample.width = 24;
  sample.height = 24;
  const ctx = sample.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  ctx.drawImage(image, 0, 0, 24, 24);
  const pixels = ctx.getImageData(0, 0, 24, 24).data;
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    sum += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
  }
  const light = sum / (pixels.length / 4) > 155;
  board.dataset.light = light ? "1" : "0";
  defaultInk = light ? "#1c1915" : "#f4efe6";
  board.style.setProperty("--ink", defaultInk);
  board.style.setProperty("--muted", light ? "#5c5348" : "#ddd4c6");
}

function filmItems() {
  return backgrounds.slice();
}

function syncCustomThumb() {
  const btn = document.getElementById("customThumb");
  const tip = document.getElementById("customThumbTip");
  if (!btn || !tip) return;
  const name = t(customBgUrl ? "cornerReplace" : "cornerHint");
  tip.textContent = name;
  btn.classList.toggle("has-photo", Boolean(customBgUrl));
  btn.style.backgroundImage = customBgUrl ? `url("${customBgUrl}")` : "";
  btn.setAttribute("aria-label", name);
  btn.setAttribute("aria-pressed", bgId === "custom" ? "true" : "false");
}

function stepItems() {
  const items = backgrounds.slice();
  if (customBgUrl) items.unshift({ file: "custom", url: customBgUrl });
  return items;
}

function itemLabel(item) {
  if (!item || item.file === "custom") return t(customBgUrl ? "myPhoto" : "addPhoto");
  return bgLabel(item);
}

function currentBgURL() {
  if (bgId === "custom") return customBgUrl || "";
  return bgId ? backgroundURL(bgId) : "";
}

function renderFilmstrip() {
  const film = document.getElementById("film");
  const items = filmItems();
  const signature = items.map((item) => `${item.file}:${item.add ? "add" : "pic"}`).join("|");
  if (film.dataset.sig !== signature) {
    film.dataset.sig = signature;
    film.replaceChildren();
    items.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "thumb";
      btn.dataset.file = item.file;
      btn.style.backgroundImage = `url("${item.url || backgroundURL(item.file)}")`;
      btn.addEventListener("click", () => applyBackgroundFile(item.file));
      film.appendChild(btn);
    });
  }
  film.querySelectorAll(".thumb").forEach((btn) => {
    const item = items.find((entry) => entry.file === btn.dataset.file);
    const label = itemLabel(item);
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-pressed", btn.dataset.file === bgId ? "true" : "false");
  });
  syncCustomThumb();
  centerActiveThumb(film.dataset.ready === "1");
  film.dataset.ready = "1";
}

function centerActiveThumb(smooth) {
  const run = () => {
    const film = document.getElementById("film");
    const active = film.querySelector('.thumb[aria-pressed="true"]');
    if (!active || film.clientWidth <= 0) return;
    const pad = Math.max(0, (film.clientWidth - active.offsetWidth) / 2);
    film.style.paddingLeft = `${pad}px`;
    film.style.paddingRight = `${pad}px`;
    const filmRect = film.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const delta = activeRect.left + activeRect.width / 2 - (filmRect.left + filmRect.width / 2);
    film.scrollTo({ left: Math.max(0, film.scrollLeft + delta), behavior: smooth ? "smooth" : "auto" });
  };
  if (smooth) run();
  else requestAnimationFrame(run);
}

function updateCaption() {
  const items = filmItems();
  const steppable = stepItems();
  bgPrev.disabled = steppable.length === 0;
  bgNext.disabled = steppable.length === 0;
  renderFilmstrip();
  if (bgId === "custom") {
    bgCaption.textContent = t(customBgUrl ? "myPhoto" : "addPhoto");
    return;
  }
  if (!bgId) {
    bgCaption.textContent = backgrounds.length ? "" : t("noBg");
    return;
  }
  const index = items.findIndex((item) => item.file === bgId);
  const item = items[index] || items[0];
  bgCaption.textContent = `${itemLabel(item)}  ${Math.max(index, 0) + 1}/${items.length}`;
}

function applyBackgroundFile(name, quiet) {
  if (name === "custom") {
    if (!customBgUrl) {
      pickCustomBg();
      return;
    }
    bgIndex = -1;
    bgId = "custom";
    showBoardBackground(customBgUrl);
    updateCaption();
    ensureImage(customBgUrl).then(tuneInk).catch(() => {});
    if (!quiet) save();
    return;
  }
  if (!backgrounds.length) {
    bgId = "";
    bgToken += 1;
    document.getElementById("bgStack").replaceChildren();
    board.dataset.light = "0";
    updateCaption();
    return;
  }
  const found = backgrounds.findIndex((bg) => bg.file === name);
  bgIndex = found >= 0 ? found : 0;
  const file = backgrounds[bgIndex].file;
  bgId = file;
  const url = backgroundURL(file);
  showBoardBackground(url);
  updateCaption();
  ensureImage(url).then(tuneInk).catch(() => {});
  if (!quiet) save();
}

let bgToken = 0;

function showBoardBackground(url) {
  const stack = document.getElementById("bgStack");
  const token = ++bgToken;
  const layer = document.createElement("div");
  layer.className = "bg-layer";
  layer.dataset.token = String(token);
  layer.style.backgroundImage = `url("${url}")`;
  stack.appendChild(layer);
  requestAnimationFrame(() => layer.classList.add("is-shown"));
  [...stack.children].forEach((el) => {
    if (el !== layer) el.classList.remove("is-shown");
  });
  window.setTimeout(() => {
    [...stack.querySelectorAll(".bg-layer")].forEach((el) => {
      if (el.dataset.token !== String(bgToken)) el.remove();
    });
  }, 520);
}

async function stepBackground(delta) {
  try {
    backgrounds = await fetchBackgrounds();
  } catch (err) {
    toast(err.message || t("noBgDir"));
  }
  const items = stepItems();
  if (!items.length) {
    applyBackgroundFile("", true);
    toast(t("addBgHint"), 4800);
    return;
  }
  let index = items.findIndex((item) => item.file === bgId);
  if (index < 0) index = 0;
  const next = items[(index + delta + items.length) % items.length];
  applyBackgroundFile(next.file);
}

function fillRoundRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  ctx.fill();
}

function paintCover(ctx, image, width, height) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawW = image.naturalWidth * scale;
  const drawH = image.naturalHeight * scale;
  ctx.drawImage(image, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
}

function buildChrome() {
  const inkBox = document.getElementById("inkSwatches");
  for (const color of INKS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = color ? "swatch" : "swatch clear";
    btn.title = color ? t("ink") : t("inkClear");
    if (color) btn.style.background = color;
    btn.addEventListener("click", () => applyInline("foreColor", color));
    inkBox.appendChild(btn);
  }
  const markBox = document.getElementById("markSwatches");
  for (const color of MARKS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = color ? "swatch" : "swatch clear";
    btn.title = color ? t("mark") : t("markClear");
    if (color) btn.style.background = color;
    btn.addEventListener("click", () => applyInline("hiliteColor", color || "transparent"));
    markBox.appendChild(btn);
  }
  const sizeBox = document.getElementById("fontSizes");
  for (const size of SIZES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "size";
    btn.textContent = String(size);
    btn.title = t("size");
    btn.addEventListener("click", () => applySize(size));
    sizeBox.appendChild(btn);
  }
}

function isClear(color) {
  if (!color || color === "transparent") return true;
  const match = color.match(/rgba?\(([^)]+)\)/);
  if (!match) return false;
  const parts = match[1].split(",").map((part) => part.trim());
  return parts.length === 4 && Number.parseFloat(parts[3]) === 0;
}

function styleOf(textNode) {
  const el = textNode.parentElement;
  const cs = getComputedStyle(el);
  let bg = "";
  let underline = false;
  let node = el;
  while (node && node !== board) {
    const computed = getComputedStyle(node);
    if (!bg && !node.classList.contains("note-body") && !node.classList.contains("note")) {
      const candidate = computed.backgroundColor;
      if (!isClear(candidate)) bg = candidate;
    }
    if (computed.textDecorationLine.includes("underline")) underline = true;
    if (node.classList.contains("note-body")) break;
    node = node.parentElement;
  }
  let spacing = 0;
  if (cs.letterSpacing && cs.letterSpacing !== "normal") spacing = Number.parseFloat(cs.letterSpacing) || 0;
  return {
    color: cs.color,
    bg,
    fontSize: Number.parseFloat(cs.fontSize) || 28,
    fontWeight: cs.fontWeight,
    fontStyle: cs.fontStyle,
    fontFamily: cs.fontFamily,
    underline,
    spacing,
  };
}

function boardMetrics() {
  const rect = board.getBoundingClientRect();
  return {
    left: rect.left,
    top: rect.top,
    scale: rect.width / (board.offsetWidth || screenW) || 1,
  };
}

function toBoard(rect, metrics) {
  return {
    x: (rect.left - metrics.left) / metrics.scale,
    y: (rect.top - metrics.top) / metrics.scale,
    w: rect.width / metrics.scale,
    h: rect.height / metrics.scale,
  };
}

function collectRuns(root) {
  const runs = [];
  const metrics = boardMetrics();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let textNode = walker.nextNode();
  while (textNode) {
    const text = textNode.nodeValue || "";
    if (text.length) {
      const style = styleOf(textNode);
      const range = document.createRange();
      range.selectNodeContents(textNode);
      const rects = [...range.getClientRects()];
      if (rects.length === 1 && text.indexOf("\n") === -1) {
        const box = toBoard(rects[0], metrics);
        if (box.w > 0.4 || text.trim()) runs.push({ text, rect: box, style });
      } else {
        let buf = "";
        let bufRect = null;
        let lastTop = null;
        const flush = () => {
          if (!buf || !bufRect) {
            buf = "";
            bufRect = null;
            return;
          }
          runs.push({ text: buf, rect: bufRect, style });
          buf = "";
          bufRect = null;
        };
        for (let i = 0; i < text.length;) {
          const step = (text.codePointAt(i) || 0) > 0xffff ? 2 : 1;
          const ch = text.slice(i, i + step);
          i += step;
          if (ch === "\n") {
            flush();
            lastTop = null;
            continue;
          }
          range.setStart(textNode, i - step);
          range.setEnd(textNode, i);
          const rect = range.getClientRects()[0];
          if (!rect || (rect.width < 0.2 && ch.trim() === "")) continue;
          const top = Math.round(rect.top);
          if (lastTop !== null && Math.abs(top - lastTop) > 1) flush();
          const box = toBoard(rect, metrics);
          if (!bufRect) bufRect = { ...box };
          else {
            const left = Math.min(bufRect.x, box.x);
            const right = Math.max(bufRect.x + bufRect.w, box.x + box.w);
            bufRect = {
              x: left,
              y: Math.min(bufRect.y, box.y),
              w: right - left,
              h: Math.max(bufRect.h, box.h, box.y + box.h - Math.min(bufRect.y, box.y)),
            };
          }
          buf += ch;
          lastTop = top;
        }
        flush();
      }
    }
    textNode = walker.nextNode();
  }
  return runs;
}

async function renderWallpaper() {
  const dpr = window.devicePixelRatio || 1;
  let canvasW = Math.round(screenW * dpr);
  let canvasH = Math.round(screenH * dpr);
  const cap = 8192;
  const limit = Math.min(1, cap / Math.max(canvasW, canvasH));
  canvasW = Math.max(1, Math.round(canvasW * limit));
  canvasH = Math.max(1, Math.round(canvasH * limit));
  const exportScale = canvasW / screenW;
  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(t("noCanvas"));
  ctx.fillStyle = "#141311";
  ctx.fillRect(0, 0, canvasW, canvasH);
  const bgURL = currentBgURL();
  if (bgURL) {
    try {
      paintCover(ctx, await ensureImage(bgURL), canvasW, canvasH);
    } catch (err) {
      console.warn(err);
    }
  }

  for (const note of board.querySelectorAll(".note")) {
    const plated = note.dataset.plate === "glass" || note.dataset.plate === "paper";
    if (plated) {
      ctx.fillStyle = note.dataset.plate === "paper" ? "rgba(247, 242, 232, 0.94)" : "rgba(12, 10, 8, 0.5)";
      fillRoundRect(
        ctx,
        (parseFloat(note.style.left) || 0) * exportScale,
        (parseFloat(note.style.top) || 0) * exportScale,
        note.offsetWidth * exportScale,
        note.offsetHeight * exportScale,
        22 * exportScale,
      );
    } else if (note.dataset.accent) {
      ctx.fillStyle = note.dataset.accent;
      ctx.fillRect(
        (parseFloat(note.style.left) || 0) * exportScale,
        (parseFloat(note.style.top) || 0) * exportScale,
        3 * exportScale,
        note.offsetHeight * exportScale,
      );
    }
    const body = note.querySelector(".note-body");
    const bodyBg = getComputedStyle(body).backgroundColor;
    if (!isClear(bodyBg)) {
      ctx.fillStyle = bodyBg;
      ctx.fillRect(
        (note.offsetLeft + body.offsetLeft) * exportScale,
        (note.offsetTop + body.offsetTop) * exportScale,
        body.offsetWidth * exportScale,
        body.offsetHeight * exportScale,
      );
    }
    const runs = collectRuns(body);
    for (const run of runs) {
      if (!run.style.bg) continue;
      ctx.fillStyle = run.style.bg;
      ctx.fillRect(run.rect.x * exportScale, run.rect.y * exportScale, Math.max(1, run.rect.w) * exportScale, run.rect.h * exportScale);
    }
    for (const run of runs) {
      const size = run.style.fontSize * exportScale;
      ctx.font = `${run.style.fontStyle} ${run.style.fontWeight} ${size}px ${run.style.fontFamily}`;
      ctx.fillStyle = run.style.color;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      if ("letterSpacing" in ctx) ctx.letterSpacing = `${run.style.spacing * exportScale}px`;
      const leading = Math.max(0, (run.rect.h - run.style.fontSize) / 2);
      const x = run.rect.x * exportScale;
      const y = (run.rect.y + leading) * exportScale;
      ctx.save();
      if (!note.dataset.plate) {
        ctx.shadowColor = board.dataset.light === "1" ? "rgba(255,255,255,0.7)" : "rgba(0,0,0,0.55)";
        ctx.shadowBlur = 8 * exportScale;
        ctx.shadowOffsetY = exportScale;
      }
      ctx.fillText(run.text, x, y);
      ctx.restore();
      if (run.style.underline) {
        ctx.fillRect(x, y + size * 0.92, Math.max(1, run.rect.w * exportScale), Math.max(1, exportScale));
      }
    }
  }
  return canvas;
}

function canvasBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error(t("blobFail")));
    }, "image/png");
  });
}

async function makeBlob() {
  endEdit();
  await new Promise((resolve) => requestAnimationFrame(resolve));
  return canvasBlob(await renderWallpaper());
}

const HELPER_URL = "http://127.0.0.1:47321";

function detectOS() {
  const hinted = navigator.userAgentData && navigator.userAgentData.platform;
  const blob = `${hinted || ""} ${navigator.platform || ""} ${navigator.userAgent || ""}`;
  if (/Windows|Win32|Win64/i.test(blob)) return "windows";
  if (/Mac|Macintosh/i.test(blob)) return "mac";
  return "other";
}

function helperFile() {
  if (detectOS() === "windows") return "helpers/Deskline-Windows.exe";
  if (detectOS() === "mac") return "helpers/Deskline-Mac.zip";
  return "";
}

function helperHint() {
  if (detectOS() === "windows") return t("helperDownWin");
  if (detectOS() === "mac") return t("helperDownMac");
  return t("helperOther");
}

async function helperAlive() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const response = await fetch(`${HELPER_URL}/health`, { signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function syncPreviewButton() {
  const button = document.getElementById("preview");
  const on = document.body.classList.contains("previewing");
  button.textContent = on ? t("previewExit") : t("preview");
  button.setAttribute("aria-pressed", on ? "true" : "false");
}

function showHelperPrompt() {
  document.getElementById("helperPromptText").textContent = t("helperNeed");
  document.getElementById("helperPrompt").hidden = false;
}

function downloadHelper() {
  const file = helperFile();
  if (!file) {
    toast(t("helperOther"), 6400);
    return false;
  }
  const link = document.createElement("a");
  link.href = file;
  link.download = file.split("/").pop();
  document.body.appendChild(link);
  link.click();
  link.remove();
  return true;
}

async function applyWallpaper() {
  if (!(await helperAlive())) {
    showHelperPrompt();
    return;
  }
  applyBtn.disabled = true;
  applyBtn.textContent = t("applying");
  let blob;
  try {
    blob = await makeBlob();
    const response = await fetch(`${HELPER_URL}/wallpaper`, {
      method: "POST",
      headers: { "Content-Type": "image/png" },
      body: blob,
    });
    const data = await response.json().catch(() => ({ ok: false, error: t("helperEmpty") }));
    if (!response.ok || !data.ok) throw new Error(data.error || t("applyFail"));
    toast(t("applied"));
  } catch (err) {
    if (err instanceof TypeError || String(err.message || "").includes("Failed to fetch")) {
      showHelperPrompt();
    } else {
      toast(err.message || t("applyFail"), 6400);
    }
  } finally {
    applyBtn.disabled = false;
    applyBtn.textContent = t("apply");
  }
}

function onKeyDown(event) {
  const field = event.target.closest && event.target.closest("input, textarea");
  const typing = field || (selected && selected.classList.contains("editing"));
  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
    event.preventDefault();
    applyWallpaper();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
    event.preventDefault();
    applyInline("bold");
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "i") {
    event.preventDefault();
    applyInline("italic");
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "u") {
    event.preventDefault();
    applyInline("underline");
    return;
  }
  if (!typing && (event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
    event.preventDefault();
    undo();
    return;
  }
  if (!typing && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
    event.preventDefault();
    stepBackground(event.key === "ArrowLeft" ? -1 : 1);
    return;
  }
  if (event.key === "Escape") {
    const popOpen = ["screenMenu", "langMenu", "wordHits"].some((id) => !document.getElementById(id).hidden);
    if (popOpen) {
      closePops();
      return;
    }
    if (document.body.classList.contains("previewing")) {
      document.body.classList.remove("previewing");
      syncPreviewButton();
      requestAnimationFrame(() => requestAnimationFrame(fit));
      return;
    }
    endEdit();
    return;
  }
  if ((event.key === "Backspace" || event.key === "Delete") && selected && !typing) {
    event.preventDefault();
    removeSelected();
    return;
  }
  if (event.key === "Enter" && selected && !typing && !event.metaKey && !event.ctrlKey) {
    event.preventDefault();
    beginEdit(selected);
  }
}

function searchWords(query) {
  const q = String(query || "").trim().toLowerCase();
  const exact = [];
  const prefix = [];
  const contains = [];
  const meaning = [];
  if (!q) return { query: q, exact, hits: [] };
  for (const card of WORD_INDEX.values()) {
    const word = String(card[0]).toLowerCase();
    const gloss = `${card[3] || ""} ${card[4] || ""}`.toLowerCase();
    if (word === q) exact.push(card);
    else if (word.startsWith(q)) prefix.push(card);
    else if (word.includes(q)) contains.push(card);
    else if (gloss.includes(q)) meaning.push(card);
  }
  return { query: q, exact, hits: exact.concat(prefix, contains, meaning).slice(0, 8), near: !exact.length && !prefix.length };
}

function placeCard(card) {
  const note = createNote({
    x: 0.08, y: 0.12, w: 0.4, html: cardHTML(card), word: card[0], size: 28, plate: nextCardPlate(),
  });
  placeWithoutOverlap(note);
}

function renderHits(result) {
  const box = document.getElementById("wordHits");
  const cards = result.hits || [];
  box.replaceChildren();
  if (!result.query) {
    box.hidden = true;
    return;
  }
  if (!cards.length) {
    const empty = document.createElement("p");
    empty.className = "known-empty";
    empty.textContent = tf("searchMiss", { q: result.query });
    box.appendChild(empty);
    openPop(box, document.getElementById("wordSearch"));
    return;
  }
  if (result.near) {
    const note = document.createElement("p");
    note.className = "known-empty";
    note.textContent = tf("searchNear", { q: result.query });
    box.appendChild(note);
  }
  for (const card of cards) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "hit";
    const meaning = lang === "en" ? card[4] : card[3];
    btn.textContent = `${card[0]}  ${meaning}`;
    btn.addEventListener("mousedown", (event) => event.preventDefault());
    btn.addEventListener("click", () => {
      placeCard(card);
      const input = document.getElementById("wordSearch");
      input.value = "";
      box.hidden = true;
    });
    box.appendChild(btn);
  }
  openPop(box, document.getElementById("wordSearch"));
}

function renderReview() {
  const due = dueCards(boardWords());
  const button = document.getElementById("reviewCount");
  if (button) button.textContent = tf("reviewCount", { n: due.length });
  const list = document.getElementById("reviewList");
  if (!list || list.hidden) return;
  list.replaceChildren();
  if (!due.length) {
    const empty = document.createElement("p");
    empty.className = "known-empty";
    empty.textContent = memory.size ? t("reviewEmpty") : t("reviewNone");
    list.appendChild(empty);
    return;
  }
  const today = dayStamp();
  for (const card of due) {
    const key = String(card[0]).toLowerCase();
    const rec = memory.get(key);
    const late = rec ? daysBetween(rec.due, today) : 0;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    const name = document.createElement("span");
    const meaning = lang === "en" ? card[4] : card[3];
    name.textContent = `${card[0]}  ${meaning}`;
    const when = document.createElement("span");
    when.className = "review-when";
    when.textContent = late > 0 ? tf("reviewLate", { n: late }) : t("reviewToday");
    chip.append(name, when);
    chip.addEventListener("click", () => {
      placeCard(card);
      const next = memory.get(key);
      toast(tf("reviewBack", { word: card[0], due: next ? shortDay(next.due) : "" }));
    });
    list.appendChild(chip);
  }
}

const NOVELTY_VOICE = /albert|bad news|bahh|bells|boing|bubbles|cellos|fred|good news|grandma|grandpa|jester|junior|organ|superstar|trinoids|whisper|wobble|zarvox|flo|shelley|sandy|samantha|kathy|karen|moira|tessa|rocko/;
const ANNOUNCER_NAMES = ["reed", "alex", "daniel", "evan", "aaron", "nathan", "tom", "eddy", "gordon", "oliver", "arthur"];

function voiceStem(voice) {
  return String(voice.name || "").toLowerCase().replace(/\s*\(.*$/, "").trim();
}

function announcerVoice() {
  const voices = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  const pool = voices.filter((voice) => /^en([_-]|$)/i.test(voice.lang || "") && !NOVELTY_VOICE.test(voiceStem(voice)));
  for (const name of ANNOUNCER_NAMES) {
    const matches = pool.filter((voice) => voiceStem(voice) === name);
    const found = matches.find((voice) => /en-US/i.test(voice.lang || "")) || matches[0];
    if (found) return found;
  }
  return pool.find((voice) => /en-US/i.test(voice.lang || "")) || pool[0] || null;
}

function tuneAnnouncer(utter, voice, rate) {
  const picked = voice || announcerVoice();
  utter.lang = picked ? picked.lang : "en-US";
  if (picked) utter.voice = picked;
  utter.rate = rate;
  utter.pitch = 0.86;
  utter.volume = 1;
}

function speakSelected() {
  const note = selectedNote();
  if (!note || !note.dataset.word) {
    toast(t("pickWord"));
    return;
  }
  if (!window.speechSynthesis) {
    toast(t("noSpeech"));
    return;
  }
  if (speechSynthesis.speaking || speechSynthesis.pending) {
    speechSynthesis.cancel();
    return;
  }
  const example = note.querySelector(".ex");
  const line = example ? example.textContent.trim() : "";
  const say = () => {
    const voice = announcerVoice();
    const word = new SpeechSynthesisUtterance(note.dataset.word);
    tuneAnnouncer(word, voice, 0.78);
    speechSynthesis.speak(word);
    if (!line) return;
    const sentence = new SpeechSynthesisUtterance(line);
    tuneAnnouncer(sentence, voice, 0.88);
    speechSynthesis.speak(sentence);
  };
  if (speechSynthesis.getVoices().length) {
    say();
    return;
  }
  const once = () => {
    speechSynthesis.removeEventListener("voiceschanged", once);
    say();
  };
  speechSynthesis.addEventListener("voiceschanged", once);
  speechSynthesis.getVoices();
}

function articleFor(word) {
  return /^[aeiou]/i.test(word) ? "an" : "a";
}

function patternLines(card) {
  const word = card[0];
  const a = articleFor(word);
  const own = String(card[5] || "").trim();
  const bank = {
    n: [`I saw ${a} ${word} on the way home.`, `This ${word} is worth remembering.`, `We talked about the ${word} after class.`],
    v: [`I will ${word} it once more.`, `Please ${word} it in a real sentence.`, `They tried to ${word} it slowly.`],
    adj: [`The room felt ${word}.`, `It looks ${word} this morning.`, `His answer was ${word}.`],
    adv: [`She said it ${word}.`, `Please speak ${word}.`, `He finished ${word}.`],
    prep: [`The book is ${word} the desk.`, `We walked ${word} the park.`, `Put it ${word} the box.`],
    pron: [`${word} can say it clearly.`, `Use ${word} in this sentence.`],
    conj: [`Stay here ${word} wait a minute.`, `I know the word, ${word} the sentence still needs work.`],
    num: [`I counted ${word}.`, `The number is ${word}.`],
    art: [`Use ${word} before a noun.`, `${word} is a small word.`],
  };
  const made = bank[card[2]] || [`Remember ${word}.`, `Say ${word} in a real sentence.`];
  const lines = [];
  if (own) lines.push(own);
  for (const line of made) if (!lines.includes(line)) lines.push(line);
  return lines;
}

function swapLine() {
  const note = selectedNote();
  if (!note || !note.dataset.word) {
    toast(t("pickWord"));
    return;
  }
  const card = WORD_INDEX.get(note.dataset.word);
  const ex = note.querySelector(".ex");
  if (!card || !ex) {
    toast(t("pickWord"));
    return;
  }
  pushUndo();
  const lines = patternLines(card);
  const current = ex.textContent.trim();
  const found = lines.indexOf(current);
  ex.textContent = lines[(found < 0 ? 0 : found + 1) % lines.length];
  save();
}

function openFiles() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("deskline", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("files")) request.result.createObjectStore("files");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function loadCustomBg() {
  const db = await openFiles();
  const blob = await new Promise((resolve, reject) => {
    const tx = db.transaction("files", "readonly");
    const request = tx.objectStore("files").get("customBg");
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
  db.close();
  if (blob instanceof Blob) customBgUrl = URL.createObjectURL(blob);
}

async function storeCustomBg(blob) {
  const db = await openFiles();
  await new Promise((resolve, reject) => {
    const tx = db.transaction("files", "readwrite");
    tx.objectStore("files").put(blob, "customBg");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  if (customBgUrl) URL.revokeObjectURL(customBgUrl);
  customBgUrl = URL.createObjectURL(blob);
}

function pickCustomBg() {
  document.getElementById("customBg").click();
}

async function onCustomBg(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    await storeCustomBg(file);
    applyBackgroundFile("custom");
  } catch (err) {
    console.warn(err);
    toast(t("photoFail"));
  }
}

function refreshGlosses() {
  board.querySelectorAll(".note[data-word]").forEach((note) => {
    const card = WORD_INDEX.get(note.dataset.word);
    const gloss = note.querySelector(".gloss");
    if (!card || !gloss) return;
    gloss.textContent = glossText(card);
  });
}

function applyLanguage() {
  document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
  document.title = t("title");
  const text = {
    addJunior: "addJunior",
    addSenior: "addSenior",
    addText: "addText",
    addLine: "addLine",
    useCustom: "useCustom",
    download: "download",
    helperPromptGo: "helperPromptGo",
    helperPromptClose: "helperPromptClose",
    apply: "apply",
    alignLeft: "left",
    alignCenter: "center",
    plateBare: "bare",
    plateGlass: "glass",
    platePaper: "paper",
    remove: "remove",
    samples: "samples",
    todayFive: "todayFive",
    speak: "speak",
    swapLine: "swapLine",
  };
  for (const [id, key] of Object.entries(text)) {
    const el = document.getElementById(id);
    if (el && !el.disabled) el.textContent = t(key);
  }
  const titles = {
    apply: "applyTitle",
    bold: "bold",
    italic: "italic",
    underline: "underline",
    alignLeft: "alignLeft",
    alignCenter: "alignCenter",
    plateBare: "plateBare",
    plateGlass: "plateGlass",
    platePaper: "platePaper",
    speak: "speakTitle",
    reviewCount: "reviewTitle",
    swapLine: "swapTitle",
  };
  for (const [id, key] of Object.entries(titles)) {
    const el = document.getElementById(id);
    if (el) el.title = t(key);
  }
  document.getElementById("wordSearch").placeholder = t("search");
  const language = document.getElementById("lang");
  language.textContent = lang === "en" ? "English" : "中文";
  language.setAttribute("aria-label", lang === "en" ? "Language" : "语言");
  document.querySelectorAll("#langMenu button").forEach((button) => {
    button.setAttribute("aria-pressed", button.dataset.lang === lang ? "true" : "false");
  });
  document.getElementById("screenHeading").textContent = t("screen");
  document.getElementById("wordsHeading").textContent = t("words");
  document.getElementById("textHeading").textContent = t("text");
  document.getElementById("customW").setAttribute("aria-label", lang === "en" ? "Width" : "宽度");
  document.getElementById("customH").setAttribute("aria-label", lang === "en" ? "Height" : "高度");
  syncSizePicks();
  document.getElementById("bgPrev").setAttribute("aria-label", t("prevBg"));
  document.getElementById("bgNext").setAttribute("aria-label", t("nextBg"));
  const prompt = document.getElementById("helperPrompt");
  if (!prompt.hidden) document.getElementById("helperPromptText").textContent = t("helperNeed");
  syncPreviewButton();
  document.getElementById("film").setAttribute("aria-label", t("film"));
  document.getElementById("format").setAttribute("aria-label", t("format"));
  placeholder.innerHTML = t("placeholder");
  document.querySelectorAll(".resize").forEach((el) => el.setAttribute("aria-label", t("resize")));
  document.querySelectorAll("#inkSwatches .swatch").forEach((btn) => {
    btn.title = btn.classList.contains("clear") ? t("inkClear") : t("ink");
  });
  document.querySelectorAll("#markSwatches .swatch").forEach((btn) => {
    btn.title = btn.classList.contains("clear") ? t("markClear") : t("mark");
  });
  document.querySelectorAll("#fontSizes .size").forEach((btn) => {
    btn.title = t("size");
  });
  refreshGlosses();
  renderReview();
  updateMeta();
  updateCaption();
}

function setLanguage(next) {
  lang = next === "en" ? "en" : "zh";
  localStorage.setItem("deskline.lang", lang);
  endEdit();
  applyLanguage();
}

async function init() {
  if (window.speechSynthesis) speechSynthesis.getVoices();
  loadCanvasSize();
  loadDesks();
  loadMemory();
  buildChrome();
  buildScreenPicks();
  try {
    await loadWords();
  } catch (err) {
    toast(err.message || t("noWords"));
  }
  try {
    await loadCustomBg();
  } catch (err) {
    console.warn(err);
  }
  const desk = currentDesk();
  const fresh = !desk || !Array.isArray(desk.notes);
  if (desk && Array.isArray(desk.notes)) desk.notes.forEach((note) => createNote(note, true));
  else sampleNotes().forEach((note) => createNote(note, true));
  applyLanguage();
  fit();
  if (fresh) relaxOverlaps();
  try {
    backgrounds = await fetchBackgrounds();
  } catch (err) {
    backgrounds = [];
    toast(err.message || t("noBgDir"));
  }
  const names = backgrounds.map((bg) => bg.file);
  const wanted = desk && desk.bg;
  if (wanted === "custom" && customBgUrl) applyBackgroundFile("custom", true);
  else applyBackgroundFile(wanted && names.includes(wanted) ? wanted : (names[0] || ""), true);
  fit();
  if (fresh || !localStorage.getItem(DESKS_KEY)) save();
  else recordBoard();
  document.getElementById("format").addEventListener("mousedown", (event) => {
    if (event.target.closest("button")) event.preventDefault();
  });
  document.getElementById("customSize").addEventListener("submit", (event) => {
    event.preventDefault();
    setCanvasSize(document.getElementById("customW").value, document.getElementById("customH").value, "custom");
  });
  document.getElementById("screenSize").addEventListener("click", () => {
    const menu = document.getElementById("screenMenu");
    if (menu.hidden) openPop(menu, document.getElementById("screenSize"));
    else closePops();
  });
  document.getElementById("lang").addEventListener("click", () => {
    const menu = document.getElementById("langMenu");
    if (menu.hidden) openPop(menu, document.getElementById("lang"));
    else closePops();
  });
  document.getElementById("langMenu").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-lang]");
    if (!button) return;
    setLanguage(button.dataset.lang);
    closePops();
  });
  document.getElementById("addText").addEventListener("click", () => {
    const note = createNote({ x: 0.08, y: 0.12, w: 0.34, html: `<div>${escapeHTML(t("textSeed"))}</div>`, size: 32 });
    placeWithoutOverlap(note);
    beginEdit(note);
  });
  function addWordCard(deck) {
    const card = nextCard(deck);
    if (!card) {
      toast(WORD_INDEX.size ? t("boardFull") : t("noWords"));
      return;
    }
    const note = createNote({ x: 0.08, y: 0.12, w: 0.4, html: cardHTML(card), word: card[0], size: 28, plate: nextCardPlate() });
    placeWithoutOverlap(note);
  }
  document.getElementById("addJunior").addEventListener("click", () => addWordCard("junior"));
  document.getElementById("addSenior").addEventListener("click", () => addWordCard("senior"));
  document.getElementById("todayFive").addEventListener("click", todayFive);
  document.getElementById("reviewCount").addEventListener("click", () => {
    const list = document.getElementById("reviewList");
    list.hidden = !list.hidden;
    renderReview();
  });
  const wordSearch = document.getElementById("wordSearch");
  wordSearch.addEventListener("input", () => renderHits(searchWords(wordSearch.value)));
  wordSearch.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const hits = searchWords(wordSearch.value).hits;
    if (!hits[0]) return;
    placeCard(hits[0]);
    wordSearch.value = "";
    document.getElementById("wordHits").hidden = true;
  });
  document.getElementById("speak").addEventListener("click", speakSelected);
  document.getElementById("swapLine").addEventListener("click", swapLine);
  document.getElementById("customBg").addEventListener("change", onCustomBg);
  document.getElementById("customThumb").addEventListener("click", pickCustomBg);
  document.getElementById("addLine").addEventListener("click", () => {
    const note = createNote({ x: 0.08, y: 0.62, w: 0.46, html: sentenceTemplate(), size: 34 });
    placeWithoutOverlap(note);
    beginEdit(note);
  });
  document.getElementById("preview").addEventListener("click", () => {
    const on = document.body.classList.toggle("previewing");
    closePops();
    syncPreviewButton();
    endEdit();
    if (on) select(null);
    requestAnimationFrame(() => requestAnimationFrame(fit));
  });
  document.getElementById("bold").addEventListener("click", () => applyInline("bold"));
  document.getElementById("italic").addEventListener("click", () => applyInline("italic"));
  document.getElementById("underline").addEventListener("click", () => applyInline("underline"));
  document.getElementById("alignLeft").addEventListener("click", () => setAlign("left"));
  document.getElementById("alignCenter").addEventListener("click", () => setAlign("center"));
  document.getElementById("plateBare").addEventListener("click", () => setPlate(""));
  document.getElementById("plateGlass").addEventListener("click", () => setPlate("glass"));
  document.getElementById("platePaper").addEventListener("click", () => setPlate("paper"));
  document.getElementById("remove").addEventListener("click", removeSelected);
  document.getElementById("samples").addEventListener("click", restoreSamples);
  document.getElementById("download").addEventListener("click", () => {
    if (downloadHelper()) toast(helperHint(), 8000);
  });
  document.getElementById("helperPromptGo").addEventListener("click", () => {
    if (!downloadHelper()) return;
    document.getElementById("helperPromptText").textContent = helperHint();
  });
  document.getElementById("helperPromptClose").addEventListener("click", () => {
    document.getElementById("helperPrompt").hidden = true;
  });
  bgPrev.addEventListener("click", () => stepBackground(-1));
  bgNext.addEventListener("click", () => stepBackground(1));
  applyBtn.addEventListener("click", applyWallpaper);
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("pointerup", onPointerUp);
  document.addEventListener("pointercancel", onPointerUp);
  document.addEventListener("selectionchange", rememberSelection);
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".pop, .pop-trigger, #wordSearch")) closePops();
    if (event.target.closest(".note") || event.target.closest(".side") || event.target.closest(".top") || event.target.closest(".dock") || event.target.closest(".pop")) return;
    endEdit();
    select(null);
  });
  window.addEventListener("resize", () => {
    fit();
    centerActiveThumb(false);
    closePops();
  });
  document.querySelector(".side").addEventListener("scroll", () => closePops(), { passive: true });
  new ResizeObserver(() => fit()).observe(document.getElementById("stageFit") || stage);
}

init().catch((err) => {
  console.error(err);
  toast(t("notReady"));
});
