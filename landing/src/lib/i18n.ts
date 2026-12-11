import { mapStrings, stripMarkers, toCyrillic } from "./transliterate";

/** Uzbek only. Latin is the default; Cyrillic is generated from it. */
export type Script = "latn" | "cyrl";
export const DEFAULT_SCRIPT: Script = "latn";

// Single source of truth: all copy is written once, in Uzbek Latin with ʻ (U+02BB) and ʼ (U+02BC).
// **word** stays untouched in Cyrillic (brands, domains); {name} is a placeholder.
// Every claim here must match docs/PRD.md. Numbers that admins can change come from /api/v1/config.
// Wording (docs/DESIGN.md §5): "savdo", never "auksion"; benefits first, features second.
const latn = {
  meta: {
    skip: "Asosiy qismga oʻtish",
  },
  nav: {
    how: "Qanday ishlaydi",
    auctions: "Savdolar",
    pricing: "Narxi",
    faq: "Savollar",
    contact: "Aloqa",
    openSite: "Saytga kirish",
    switchTo: "Кириллча",
    switchLabel: "Kirill yozuviga oʻtish",
  },
  hero: {
    eyebrow: "Onlayn mol bozori",
    title: "Mol bozori endi choʻntagingizda",
    subtitle:
      "Qoʻy, qoramol, echki, tovuq va boshqa hayvonlarni bozorga bormasdan soting va sotib oling. Xaridorlar narx taklif qiladi, kimga sotishni esa oʻzingiz hal qilasiz.",
    primary: "Savdolarni koʻrish",
    secondary: "Mol sotish",
    factCommission: "Eʼlon berish bepul, faqat mol sotilsa {rate} komissiya",
    factCommissionNoRate: "Eʼlon berish bepul, komissiya faqat mol sotilsa olinadi",
    factBuyer: "Xaridor uchun mutlaqo bepul",
    factContacts: "Raqamingiz faqat kelishgandan keyin ochiladi",
    photoAlt: "Yaylovdagi qoʻylar",
    photoAlt2: "Fermadagi sigirlar",
    photoAlt3: "Naslli buqa",
  },
  auctions: {
    title: "Hozir ochiq savdolar",
    subtitle: "Saytdagi haqiqiy eʼlonlar. Yoqqanini tanlang va narxingizni taklif qiling.",
    live: "Jonli",
    scheduled: "Tez orada",
    askingPrice: "Sotuvchi narxi",
    topBid: "Eng yuqori taklif",
    noBids: "Hali taklif yoʻq",
    endsAt: "Tugaydi: {time}",
    startsAt: "Boshlanadi: {time}",
    bidders: "{count} ta xaridor",
    weight: "{kg} kg",
    weightApprox: "~{kg} kg",
    noPhoto: "Rasm yoʻq",
    video: "Video",
    viewAll: "Barcha savdolar",
    empty: "Hozir ochiq savdo yoʻq. Molingizni birinchi boʻlib savdoga qoʻying.",
    emptyCta: "Mol sotish",
    error: "Savdolarni hozir yuklab boʻlmadi. Ularni saytda koʻrishingiz mumkin.",
    errorCta: "Saytni ochish",
  },
  animals: {
    title: "Qoramoldan bedanagacha",
    subtitle: "Hayvon turini tanlang va hozir ochiq savdolarni koʻring.",
    item: "{name} savdosi",
  },
  compare: {
    title: "Oddiy bozordan nimasi qulay?",
    subtitle: "Odatdagi mol bozori bilan solishtiring.",
    bazaar: "Mol bozorida",
    zotdor: "Zotdorda",
    items: [
      {
        title: "Vaqt va yoʻl",
        bazaar: "Tong sahar mol ortib yoʻlga chiqasiz, kun boʻyi turasiz. Sotilmasa, qaytarib olib kelasiz.",
        zotdor: "Molni uyda suratga olasiz. Eʼloningizni boshqa tuman va viloyatlardagi xaridorlar ham koʻradi.",
      },
      {
        title: "Narx",
        bazaar: "Narxni oldingizda turgan bir-ikki xaridor bilan kelishasiz. Boshqasi koʻproq berarmidi, bilmaysiz.",
        zotdor: "Xaridorlar bir-biridan oshirib taklif beradi. Hammasini koʻrib, eng maʼqulini tanlaysiz.",
      },
      {
        title: "Xarajat",
        bazaar: "Yoʻl kira, bozor joyi, vositachi — mol sotilmasa ham pul ketadi.",
        zotdor: "Eʼlon berish bepul. Komissiya faqat mol sotilganda olinadi, xaridor esa hech narsa toʻlamaydi.",
      },
      {
        title: "Ishonch",
        bazaar: "Guruhlardagi rasm eski yoki boshqa moldan boʻlishi mumkin. Sotuvchini tekshirishning imkoni yoʻq.",
        zotdor: "Rasm va video faqat ilova kamerasida olinadi. Har bir sotuvchining bahosi koʻrinib turadi.",
      },
    ],
  },
  how: {
    title: "Qanday ishlaydi",
    sellerTab: "Sotuvchiga",
    buyerTab: "Xaridorga",
    seller: [
      {
        title: "Telegram orqali kiring",
        text: "Telefon raqamingizni kiriting va **Telegram** botda tasdiqlang. Parol eslab qolish shart emas.",
      },
      {
        title: "Molni suratga oling",
        text: "Ilova kamerasi bilan kamida 4 ta rasm va 1 ta video oling. Xaridor molni xuddi bozordagidek koʻradi.",
      },
      {
        title: "Narx va muddatni belgilang",
        text: "Oʻzingiz xohlagan narxni yozing va savdo qancha davom etishini tanlang: {min}dan {max}gacha.",
        plain: "Oʻzingiz xohlagan narxni yozing va savdo qancha davom etishini tanlang.",
      },
      {
        title: "Eng maʼqul xaridorni tanlang",
        text: "Savdo tugagach, 48 soat ichida istalgan taklifni qabul qilasiz: eng qimmatini yoki eng yaqindagisini. Shundan keyin ikki tomonga bir-birining telefoni ochiladi.",
      },
    ],
    buyer: [
      {
        title: "Kerakli molni toping",
        text: "Hudud, hayvon turi, zot va narx boʻyicha qidiring yoki yaqin atrofdagi savdolarni koʻring.",
      },
      {
        title: "Narxingizni taklif qiling",
        text: "Sotuvchi narxidan pastroq taklif ham berish mumkin, lekin uning {minPct} foizidan kam emas. Ismingiz boshqalarga koʻrinmaydi: siz “Xaridor #N” boʻlasiz.",
        plain: "Sotuvchi narxidan pastroq taklif ham berish mumkin. Ismingiz boshqalarga koʻrinmaydi: siz “Xaridor #N” boʻlasiz.",
      },
      {
        title: "Oʻrningizni kuzating",
        text: "Taklifingizni istalgan payt yangilashingiz mumkin. Taklifingiz nechanchi oʻrinda ekanini koʻrib turasiz.",
      },
      {
        title: "Sotuvchi bilan kelishing",
        text: "Sotuvchi taklifingizni qabul qilsa, uning ismi va telefoni sizga ochiladi. Molni oʻz koʻzingiz bilan koʻrib, savdoni yakunlaysiz.",
      },
    ],
    cta: "Hoziroq boshlash",
  },
  trust: {
    title: "Xotirjam savdo qiling",
    items: [
      {
        title: "Faqat jonli suratlar",
        text: "Rasm va video faqat ilova kamerasida olinadi. Galereyadan yoki internetdan olingan surat bilan eʼlon berib boʻlmaydi.",
      },
      {
        title: "Har bir eʼlon tekshiriladi",
        text: "Tavsifda telefon raqami, havola yoki haqorat yoʻqligi avtomatik tekshiriladi. Shubhali eʼlonni moderator koʻrib chiqadi.",
      },
      {
        title: "Raqamingiz begonalarga koʻrinmaydi",
        text: "Ism va telefon faqat bitim tuzilgandan keyin ochiladi. Savdo davomida raqamingizni hech kim koʻrmaydi.",
      },
      {
        title: "Kim bilan ishlayotganingizni bilasiz",
        text: "Bitimdan keyin tomonlar bir-birini 1–5 ball bilan baholaydi. Profilda oʻrtacha baho va bitimlar soni koʻrinadi.",
      },
      {
        title: "Shikoyat va moderatsiya",
        text: "Shubhali eʼlon yoki foydalanuvchi ustidan shikoyat qilish mumkin. Moderator eʼlonni ham, foydalanuvchini ham bloklay oladi.",
      },
      {
        title: "Sotilmasa, komissiya qaytadi",
        text: "Bitimdan keyin 7 kun ichida “Bitim boʻlmadi” arizasini bering. Ariza asosli boʻlsa, komissiya balansingizga qaytariladi.",
      },
    ],
  },
  pricing: {
    title: "Qancha turadi?",
    subtitle: "Roʻyxatdan oʻtish, eʼlon berish va narx taklif qilish bepul. Toʻlov faqat mol sotilganda.",
    sellerTitle: "Sotuvchi",
    sellerValueNoRate: "Faqat sotilganda",
    sellerDesc: "qabul qilingan taklif summasidan, faqat mol sotilganda",
    sellerPoints: [
      "Eʼlon qilishda narxning shu ulushi balansingizda band qilinadi",
      "Bitim boʻlmasa yoki savdo bekor qilinsa, band qilingan summa toʻliq qaytadi",
      "Yangi akkauntga komissiya uchun bonus beriladi",
      "Har bir bitimdan keyin komissiyaning bir qismi bonus hamyonga qaytadi",
      "Balans **Click** orqali toʻldiriladi",
    ],
    example: "Misol: mol {price}ga sotilsa, komissiya {fee} boʻladi.",
    exampleCashback: "Misol: mol {price}ga sotilsa, komissiya {fee}, bonus hamyonga {cashback} qaytadi.",
    buyerTitle: "Xaridor",
    buyerValue: "Bepul",
    buyerDesc: "xaridor platformaga hech narsa toʻlamaydi",
    buyerPoints: [
      "Narx taklif qilish bepul",
      "Balansni toʻldirish shart emas",
      "Mol puli sotuvchi bilan bevosita kelishiladi",
    ],
  },
  faq: {
    title: "Koʻp beriladigan savollar",
    items: [
      {
        q: "**Zotdor** nima?",
        a: "**Zotdor** — onlayn mol bozori: qoʻy, qoramol, echki, ot, tovuq va boshqa hayvonlar savdosi. Sotuvchi molni suratga olib eʼlon beradi, xaridorlar narx taklif qiladi, sotuvchi esa eng maʼqul taklifni tanlaydi. Sayt **web.zotdor.uz** manzilida ishlaydi.",
      },
      {
        q: "Bu auksionmi?",
        a: "Yoʻq. Auksionda eng koʻp narx bergan avtomatik yutadi. **Zotdor**da esa kimga sotishni sotuvchining oʻzi hal qiladi: narxga, masofaga va xaridorning bahosiga qarab. Bu oddiy bozordagi savdolashuvning oʻzi, faqat xaridorlar koʻproq.",
      },
      {
        q: "Qoʻy yoki molni onlayn qanday sotaman?",
        a: "**web.zotdor.uz** saytida “Sotish” tugmasini bosing, molni kamida 4 ta rasm va 1 ta videoga oling, narx va savdo muddatini belgilang. Eʼlon chiqishi bilan xaridorlar narx taklif qila boshlaydi.",
      },
      {
        q: "Qanday roʻyxatdan oʻtaman?",
        a: "**web.zotdor.uz** saytida telefon raqamingizni kiriting va **Telegram** botda kontaktingizni ulashing. Faqat +998 raqamlar qabul qilinadi.",
      },
      {
        q: "Savdo qancha davom etadi?",
        a: "Sotuvchi {min}dan {max}gacha boʻlgan muddatni tanlaydi. Savdo darhol yoki {days} kun ichidagi istalgan vaqtda boshlanishi mumkin.",
      },
      {
        q: "Sotuvchining telefonini qachon koʻraman?",
        a: "Sotuvchi taklifingizni qabul qilgandan keyin. Shu paytgacha ikki tomonning ismi va telefoni yashirin turadi.",
      },
      {
        q: "Komissiya qancha va uni kim toʻlaydi?",
        a: "Komissiyani faqat sotuvchi toʻlaydi va faqat mol sotilganda: qabul qilingan taklif summasining {rate}. Xaridor uchun platforma bepul.",
      },
      {
        q: "Mol puli qanday toʻlanadi?",
        a: "Mol pulini xaridor sotuvchiga bevosita, oʻzaro kelishilgan usulda toʻlaydi. Platforma mol pulini oʻrtada ushlab turmaydi.",
      },
      {
        q: "Qaysi hayvonlarni sotish va sotib olish mumkin?",
        a: "Qoramol (buqa, sigir, buzoq), qoʻy, echki, ot, tuya, tovuq, kurka, oʻrdak, gʻoz, bedana, quyon va boshqalar. Har bir eʼlonda bitta hayvon sotiladi.",
      },
      {
        q: "Qaysi viloyatlarda ishlaydi?",
        a: "Butun Oʻzbekiston boʻylab. Qidiruvda viloyat va tumanni tanlab, oʻzingizga yaqin savdolarni topasiz.",
      },
      {
        q: "Telefonga dastur oʻrnatish kerakmi?",
        a: "Shart emas: **web.zotdor.uz** telefon brauzerida ishlaydi. Uni bosh ekranga qoʻshib, oddiy ilovadek ochish mumkin.",
      },
      {
        q: "Nega rasmni galereyadan yuklab boʻlmaydi?",
        a: "Rasm va video faqat ilova ichidagi kamera bilan olinadi. Shunday qilib eski yoki boshqa joydan olingan suratlar eʼlonga tushmaydi.",
      },
      {
        q: "Bitim amalga oshmasa nima boʻladi?",
        a: "Sotuvchi bitimdan keyin 7 kun ichida “Bitim boʻlmadi” arizasini beradi. Moderator arizani asosli deb topsa, komissiya balansga qaytariladi.",
      },
    ],
  },
  contact: {
    title: "Ariza qoldiring",
    subtitle:
      "Savolingiz bormi yoki molingizni savdoga qoʻyishda yordam kerakmi? Raqamingizni qoldiring, siz bilan oʻzimiz bogʻlanamiz.",
    name: "Ismingiz",
    namePlaceholder: "Masalan: Anvar",
    phone: "Telefon raqamingiz",
    region: "Hudud",
    regionPlaceholder: "Hududni tanlang (ixtiyoriy)",
    regionsError: "Hududlar roʻyxatini yuklab boʻlmadi. Bu maydonni oʻtkazib yuborishingiz mumkin.",
    role: "Siz kimsiz?",
    roles: { seller: "Sotuvchiman", buyer: "Xaridorman", both: "Ikkalasi ham" },
    message: "Xabar (ixtiyoriy)",
    messagePlaceholder: "Masalan: 3 ta buqam bor, ularni qanday sotaman?",
    submit: "Arizani yuborish",
    submitting: "Yuborilmoqda…",
    nameError: "Ismingizni kiriting (kamida 2 ta harf).",
    phoneError: "Telefon raqamini +998 XX XXX XX XX koʻrinishida kiriting.",
    roleError: "Kim ekaningizni tanlang.",
    networkError: "Arizani yuborib boʻlmadi. Internetni tekshirib, qayta urinib koʻring.",
    privacy: "Raqamingiz faqat siz bilan bogʻlanish uchun ishlatiladi va uchinchi shaxslarga berilmaydi.",
    privacyLink: "Maxfiylik siyosati",
    successTitle: "Rahmat, {name}!",
    successText:
      "Arizangiz qabul qilindi, tez orada siz bilan bogʻlanamiz. Hozirning oʻzida saytga kirib, savdolarni koʻrishingiz mumkin.",
    again: "Yana ariza qoldirish",
  },
  finalCta: {
    title: "Molingizni bugun savdoga qoʻying",
    text: "Bozorga borish shart emas. Roʻyxatdan oʻtish uchun telefon raqami va **Telegram** kifoya.",
  },
  footer: {
    tagline: "Onlayn mol bozori: qoʻy, qoramol, echki, tovuq va boshqa hayvonlar savdosi",
    site: "Sayt",
    channel: "**Telegram** kanal",
    bot: "**Telegram** bot",
    phone: "Telefon",
    rights: "© {year} **Zotdor.uz**",
    legal: "Huquqiy hujjatlar",
    terms: "Foydalanish shartlari",
    privacy: "Maxfiylik siyosati",
    offer: "Ommaviy oferta",
    downloads: "Yuklab olish",
  },
  downloads: {
    home: "Bosh sahifa",
    title: "Yuklab olish",
    subtitle: "**Zotdor** Android ilovasi va loyiha haqidagi taqdimotlar.",
    appTitle: "**Zotdor** — Android ilova",
    appText:
      "Sayt bilan bir xil imkoniyatlar, lekin telefoningizda alohida ilova sifatida. Taklif, savdo va bitim haqidagi xabarlar ilova yopiq boʻlsa ham keladi.",
    appMeta: "Versiya {version} · Android 7.0 va undan yuqori · {size}",
    appButton: "APK yuklab olish",
    installTitle: "Qanday oʻrnatiladi",
    installSteps: [
      "Faylni telefoningizga yuklab oling.",
      "Telefon soʻrasa, brauzerga «Nomaʼlum ilovalarni oʻrnatish»ga ruxsat bering.",
      "Yuklangan faylni oching va «Oʻrnatish» tugmasini bosing.",
    ],
    decksTitle: "Taqdimotlar",
    decksText: "PowerPoint formatida. Ichidagi menyu orqali kerakli boʻlimga oʻtish mumkin.",
    deckUsers: "Foydalanuvchilar uchun",
    deckUsersText: "Savdo qanday ochiladi, xaridor qanday tanlanadi, xarajat va xavfsizlik.",
    deckInvestors: "Investorlar uchun",
    deckInvestorsText: "Bozor, biznes model, raqobatdagi ustunliklar va rivojlanish rejasi.",
    deckGov: "Davlat tashkilotlari uchun",
    deckGovText: "Raqamlashtirishdagi ahamiyati, davlat va jamiyatga foydasi, hamkorlik takliflari.",
    deckMeta: "PPTX · {size}",
    download: "Yuklab olish",
  },
  units: {
    minutes: "{n} daqiqa",
    hours: "{n} soat",
    som: "soʻm",
    months: [
      "yanvar",
      "fevral",
      "mart",
      "aprel",
      "may",
      "iyun",
      "iyul",
      "avgust",
      "sentabr",
      "oktabr",
      "noyabr",
      "dekabr",
    ],
  },
};

export type Dict = typeof latn;

const cyrl = mapStrings(latn, toCyrillic);

export const dictionaries: Record<Script, Dict> = {
  latn: mapStrings(latn, stripMarkers),
  cyrl: { ...cyrl, nav: { ...cyrl.nav, switchTo: "Lotincha", switchLabel: "Lotin yozuviga oʻtish" } },
};

/** "Rahmat, {name}!" + {name: "Anvar"} → "Rahmat, Anvar!" */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{([a-zA-Z]+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}
