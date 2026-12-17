import { createHash } from "node:crypto";

const APP_ID = process.env.ONESIGNAL_APP_ID;
const REST_API_KEY = process.env.ONESIGNAL_REST_API_KEY;
const MODE = process.env.REMINDER_MODE;
const TARGET_EMPLOYEE = process.env.TARGET_EMPLOYEE || "";

if (!APP_ID || !REST_API_KEY) {
  throw new Error("Missing ONESIGNAL_APP_ID or ONESIGNAL_REST_API_KEY secret.");
}
if (!["today", "tomorrow"].includes(MODE)) {
  throw new Error("REMINDER_MODE must be today or tomorrow.");
}

const employees = [
  { key: "sayed_ahmed", name: "سيد أحمد", externalId: "tek_employee_sayed_ahmed" },
  { key: "ghassan_wathiq", name: "غسان واثق", externalId: "tek_employee_ghassan_wathiq" },
  { key: "ghaith_kareem", name: "غيث كريم", externalId: "tek_employee_ghaith_kareem" },
  { key: "mohammed_hussein", name: "محمد حسين", externalId: "tek_employee_mohammed_hussein" },
];

function baghdadDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Baghdad",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(p => p.type !== "literal").map(p => [p.type, Number(p.value)]));
}

function dateString({ year, month, day }) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function targetDateForMode() {
  const p = baghdadDateParts();
  const base = new Date(Date.UTC(p.year, p.month - 1, p.day + (MODE === "tomorrow" ? 1 : 0)));
  return { year: base.getUTCFullYear(), month: base.getUTCMonth() + 1, day: base.getUTCDate() };
}

function employeeIndexForDate(parts) {
  // Keep this anchor and rotation identical to index.html:
  // 2026-08-01 = Sayed Ahmed (index 0), then rotate daily.
  const anchor = Date.UTC(2026, 7, 1);
  const target = Date.UTC(parts.year, parts.month - 1, parts.day);
  const diffDays = Math.round((target - anchor) / 86400000);
  return ((diffDays % 4) + 4) % 4;
}

function stableIdempotencyKey(value) {
  const bytes = createHash("sha256").update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

const targetDate = targetDateForMode();
const targetDateISO = dateString(targetDate);
const scheduledEmployee = employees[employeeIndexForDate(targetDate)];
const employee = TARGET_EMPLOYEE
  ? employees.find(item => item.key === TARGET_EMPLOYEE)
  : scheduledEmployee;
if (!employee) {
  throw new Error(`Unknown TARGET_EMPLOYEE: ${TARGET_EMPLOYEE}`);
}
const dateArabic = new Intl.DateTimeFormat("ar-IQ", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
}).format(new Date(Date.UTC(targetDate.year, targetDate.month - 1, targetDate.day, 12)));

const isTomorrow = MODE === "tomorrow";
const headingAr = TARGET_EMPLOYEE
  ? (isTomorrow ? "🔔 اختبار تذكير مناوبة الغد" : "🔔 اختبار تذكير مناوبة اليوم")
  : (isTomorrow ? "🔔 تذكير بمناوبة الغد" : "🔔 اليوم مناوبتك");
const contentAr = TARGET_EMPLOYEE
  ? `هذه رسالة اختبار موجهة إلى ${employee.name} فقط. تاريخ التذكير التجريبي: ${dateArabic}.`
  : (isTomorrow
      ? `تذكير: غداً ${dateArabic} أنت الموظف المناوب في تكنوكور.`
      : `اليوم ${dateArabic} أنت الموظف المناوب في تكنوكور. نتمنى لك يوماً موفقاً.`);
const headingEn = TARGET_EMPLOYEE
  ? (isTomorrow ? "Test: tomorrow shift reminder" : "Test: today's shift reminder")
  : (isTomorrow ? "Shift reminder for tomorrow" : "Your shift is today");
const contentEn = TARGET_EMPLOYEE
  ? `This is a test message for ${employee.name} only. Test reminder date: ${targetDateISO}.`
  : (isTomorrow
      ? `Reminder: you are on duty tomorrow, ${targetDateISO}.`
      : `You are on duty today, ${targetDateISO}.`);

const payload = {
  app_id: APP_ID,
  target_channel: "push",
  include_aliases: { external_id: [employee.externalId] },
  headings: { ar: headingAr, en: headingEn },
  contents: { ar: contentAr, en: contentEn },
  idempotency_key: stableIdempotencyKey(`teknocore:${MODE}:${targetDateISO}:${employee.key}`),
  name: `Teknocore ${MODE} shift reminder ${targetDateISO} ${employee.key}`,
  data: { employee: employee.key, shift_date: targetDateISO, reminder: MODE },
};

const response = await fetch("https://api.onesignal.com/notifications", {
  method: "POST",
  headers: {
    Authorization: `Key ${REST_API_KEY}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  },
  body: JSON.stringify(payload),
});

const result = await response.json().catch(() => ({}));
if (!response.ok) {
  throw new Error(`OneSignal API ${response.status}: ${JSON.stringify(result)}`);
}
if (!result.id) {
  throw new Error(`OneSignal did not create a notification: ${JSON.stringify(result.errors ?? result)}`);
}
console.log(JSON.stringify({
  status: "sent",
  mode: MODE,
  targetDate: targetDateISO,
  employee: employee.name,
  employeeOverride: Boolean(TARGET_EMPLOYEE),
  notificationId: result.id,
  errors: result.errors ?? null,
}, null, 2));
