/* CareBridge AI – Data model, seed data, quota rules, and localStorage persistence */
(function (global) {
  "use strict";

  const STORAGE_KEY = "carebridge_state_v2";
  const API_KEY_STORAGE = "carebridge_gemini_key";

  const ITEM_META = {
    noodles: { key: "noodles", label: "Mì tôm", fullLabel: "Thùng mì tôm", unit: "thùng" },
    water: { key: "water", label: "Nước sạch", fullLabel: "Thùng nước sạch", unit: "thùng" },
    lifejackets: { key: "lifejackets", label: "Áo phao", fullLabel: "Áo phao", unit: "áo" },
    medicine: { key: "medicine", label: "Túi thuốc", fullLabel: "Túi thuốc", unit: "túi" }
  };

  const ITEM_KEYS = ["noodles", "water", "lifejackets", "medicine"];

  const LEVEL_META = {
    RED: { code: "RED", order: 0, label: "Khẩn cấp thật", shortLabel: "Đỏ – Khẩn cấp", badgeClass: "badge-red", dotClass: "dot-red" },
    YELLOW: { code: "YELLOW", order: 1, label: "Cần thiết / Thiếu hàng", shortLabel: "Vàng – Cần thiết", badgeClass: "badge-amber", dotClass: "dot-amber" },
    GREEN: { code: "GREEN", order: 2, label: "Hỗ trợ sau lũ", shortLabel: "Xanh – Sau lũ", badgeClass: "badge-green", dotClass: "dot-green" }
  };

  // Các vùng cắt bản đồ toàn khu vực Miền Trung & Tây Nguyên
  const DAKLAK_ZONES = [
    {
      id: "ha_tinh_nghe_an",
      name: "Nghệ An – Hà Tĩnh",
      center: [18.45, 105.85],
      bounds: [[18.00, 105.30], [18.00, 106.45], [18.95, 106.45], [18.95, 105.30]]
    },
    {
      id: "quang_binh_tri",
      name: "Quảng Bình – Quảng Trị",
      center: [17.10, 106.85],
      bounds: [[16.60, 106.20], [16.60, 107.45], [17.85, 107.45], [17.85, 106.20]]
    },
    {
      id: "hue_da_nang",
      name: "TT. Huế – Đà Nẵng",
      center: [16.25, 107.85],
      bounds: [[15.85, 107.25], [15.85, 108.35], [16.65, 108.35], [16.65, 107.25]]
    },
    {
      id: "quang_nam_ngai",
      name: "Quảng Nam – Quảng Ngãi",
      center: [15.35, 108.55],
      bounds: [[14.80, 107.90], [14.80, 109.10], [15.90, 109.10], [15.90, 107.90]]
    },
    {
      id: "dak_lak",
      name: "Đắk Lắk – Tây Nguyên",
      center: [12.75, 108.15],
      bounds: [[12.20, 107.55], [12.20, 108.75], [13.35, 108.75], [13.35, 107.55]]
    },
    {
      id: "binh_dinh_phu_yen",
      name: "Bình Định – Phú Yên",
      center: [13.45, 109.15],
      bounds: [[12.85, 108.70], [12.85, 109.45], [14.30, 109.45], [14.30, 108.70]]
    }
  ];

  // Tọa độ ước lượng theo địa bàn Miền Trung & Tây Nguyên
  const LOCATION_COORDS = [
    { key: "nghe an", zoneId: "ha_tinh_nghe_an", lat: 18.679, lng: 105.681 },
    { key: "ha tinh", zoneId: "ha_tinh_nghe_an", lat: 18.343, lng: 105.905 },
    { key: "cam xuyen", zoneId: "ha_tinh_nghe_an", lat: 18.235, lng: 106.002 },
    { key: "minh hoa", zoneId: "quang_binh_tri", lat: 17.781, lng: 105.984 },
    { key: "tan hoa", zoneId: "quang_binh_tri", lat: 17.768, lng: 106.038 },
    { key: "quang binh", zoneId: "quang_binh_tri", lat: 17.469, lng: 106.622 },
    { key: "hai lang", zoneId: "quang_binh_tri", lat: 16.706, lng: 107.256 },
    { key: "trieu phong", zoneId: "quang_binh_tri", lat: 16.791, lng: 107.175 },
    { key: "quang tri", zoneId: "quang_binh_tri", lat: 16.750, lng: 107.185 },
    { key: "phong dien", zoneId: "hue_da_nang", lat: 16.583, lng: 107.358 },
    { key: "phu loc", zoneId: "hue_da_nang", lat: 16.265, lng: 107.882 },
    { key: "thua thien hue", zoneId: "hue_da_nang", lat: 16.463, lng: 107.591 },
    { key: "hue", zoneId: "hue_da_nang", lat: 16.463, lng: 107.591 },
    { key: "hoa vang", zoneId: "hue_da_nang", lat: 16.012, lng: 108.118 },
    { key: "da nang", zoneId: "hue_da_nang", lat: 16.054, lng: 108.202 },
    { key: "duy xuyen", zoneId: "quang_nam_ngai", lat: 15.822, lng: 108.234 },
    { key: "quang nam", zoneId: "quang_nam_ngai", lat: 15.573, lng: 108.474 },
    { key: "quang ngai", zoneId: "quang_nam_ngai", lat: 15.121, lng: 108.804 },
    { key: "buon ma thuot", zoneId: "dak_lak", lat: 12.666, lng: 108.038 },
    { key: "ea kar", zoneId: "dak_lak", lat: 12.795, lng: 108.485 },
    { key: "dak lak", zoneId: "dak_lak", lat: 12.666, lng: 108.038 },
    { key: "binh dinh", zoneId: "binh_dinh_phu_yen", lat: 13.782, lng: 109.219 },
    { key: "phu yen", zoneId: "binh_dinh_phu_yen", lat: 13.095, lng: 109.296 }
  ];

  function resolveZoneId(record) {
    if (record && record.zoneId) return record.zoneId;
    const combined = stripVietnamese(((record && record.address) || "") + " " + ((record && record.area) || ""));
    for (const loc of LOCATION_COORDS) {
      if (combined.includes(loc.key)) return loc.zoneId;
    }
    return "hue_da_nang";
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  function hashOffset(seedStr) {
    let h = 0;
    const s = String(seedStr || "");
    for (let i = 0; i < s.length; i += 1) {
      h = (h * 31 + s.charCodeAt(i)) % 10000;
    }
    const latOff = ((h % 100) / 100 - 0.5) * 0.045;
    const lngOff = (((Math.floor(h / 100)) % 100) / 100 - 0.5) * 0.045;
    return { latOff, lngOff };
  }

  function resolveCoordinates(record) {
    if (record && typeof record.lat === "number" && typeof record.lng === "number") {
      return { lat: record.lat, lng: record.lng };
    }
    const addr = stripVietnamese((record && record.address) || "");
    const area = stripVietnamese((record && record.area) || "");
    const combined = addr + " " + area;
    const off = hashOffset((record && record.id) || combined);

    for (const loc of LOCATION_COORDS) {
      if (combined.includes(loc.key)) {
        return {
          lat: Number((loc.lat + off.latOff * 0.6).toFixed(5)),
          lng: Number((loc.lng + off.lngOff * 0.6).toFixed(5))
        };
      }
    }
    // Mặc định trung tâm Miền Trung (Huế – Đà Nẵng)
    return {
      lat: Number((16.25 + off.latOff).toFixed(5)),
      lng: Number((107.85 + off.lngOff).toFixed(5))
    };
  }

  // 4 tình huống mẫu bấm nhanh ở Tab Người gặp nạn
  const QUICK_SCENARIOS = {
    emergency:
      "CỨU KHẨN CẤP! Gia đình ông Lê Văn Dũng, 6 người ở xã Hòa Phú, TP. Buôn Ma Thuột, Đắk Lắk. Nước lũ dâng nhanh ngập tới nóc nhà, có 1 cụ già 84 tuổi và 2 trẻ nhỏ, mất điện, sắp hết pin. SĐT: 0978 234 561.",
    essentials:
      "Nhờ đoàn hỗ trợ hộ bà Phạm Thị Hoa, 4 người ở thị trấn Ea Kar, huyện Ea Kar, Đắk Lắk. Gia đình bị cô lập nhẹ, thiếu mì tôm, nước sạch và 1 túi thuốc cảm sốt. SĐT: 0935 612 884.",
    duplicate:
      "Chị Nguyễn Thị Lan, 5 người ở xã Ea Kao, TP. Buôn Ma Thuột, Đắk Lắk vẫn đang chờ hỗ trợ mì tôm và nước sạch, nước ngập sâu, có người già và trẻ nhỏ. SĐT 0983 456 789.",
    overquota:
      "Gia đình ông Hồ Văn Dần, 4 người tại xã Quảng Phú, huyện Cư M'gar, Đắk Lắk nhờ đoàn phát thêm mì tôm và nước sạch giúp gia đình với ạ. Liên hệ số 0914 888 222."
  };

  function calculateQuota(peopleCount, level, flags) {
    const people = Math.max(1, Math.min(50, Number(peopleCount) || 1));
    const opts = flags || {};

    const noodles = Math.max(1, Math.ceil(people / 2));
    const water = Math.max(1, Math.ceil(people / 2));

    let lifejackets = 0;
    if (level === "RED" || opts.needsLifejacket) {
      lifejackets = Math.min(people, Math.max(1, opts.lifejacketCount || people));
    }

    let medicine = 0;
    if (level === "RED" || opts.needsMedicine || opts.hasElderly || opts.hasSick || opts.hasChildren) {
      medicine = Math.max(1, Math.ceil(people / 5));
    }

    return { noodles, water, lifejackets, medicine };
  }

  function sumItems(obj) {
    if (!obj) return 0;
    return ITEM_KEYS.reduce((total, key) => total + Math.max(0, Number(obj[key]) || 0), 0);
  }

  function getQuotaStats(record) {
    const quota = record.quota || { noodles: 1, water: 1, lifejackets: 0, medicine: 0 };
    const received = record.received || { noodles: 0, water: 0, lifejackets: 0, medicine: 0 };

    const remaining = {};
    let totalQuota = 0;
    let totalReceived = 0;
    let totalRemaining = 0;

    ITEM_KEYS.forEach((key) => {
      const q = Math.max(0, Number(quota[key]) || 0);
      const r = Math.min(q, Math.max(0, Number(received[key]) || 0));
      const rem = Math.max(0, q - r);
      remaining[key] = rem;
      totalQuota += q;
      totalReceived += r;
      totalRemaining += rem;
    });

    const percent = totalQuota > 0 ? Math.round((totalReceived / totalQuota) * 100) : 100;
    const isFull = totalQuota > 0 && totalRemaining === 0;

    return {
      quota,
      received,
      remaining,
      totalQuota,
      totalReceived,
      totalRemaining,
      percent,
      isFull
    };
  }

  function sortActiveCases(cases) {
    return cases.slice().sort((a, b) => {
      const orderA = (LEVEL_META[a.level] || LEVEL_META.GREEN).order;
      const orderB = (LEVEL_META[b.level] || LEVEL_META.GREEN).order;
      if (orderA !== orderB) return orderA - orderB;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
  }

  function stripVietnamese(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase()
      .trim();
  }

  function normalizePhone(phone) {
    return String(phone || "").replace(/\D/g, "");
  }

  function buildSeedState() {
    const now = Date.now();
    const min = 60 * 1000;

    const activeCases = [
      {
        id: "CB-101",
        name: "Gia đình chị Nguyễn Thị Lan",
        phone: "0983 456 789",
        address: "Xã Ea Kao, TP. Buôn Ma Thuột, Đắk Lắk",
        area: "Đắk Lắk",
        zoneId: "dak_lak",
        peopleCount: 5,
        level: "RED",
        levelReason: "Ngập sâu tới ngực, có cụ già 78 tuổi và 2 trẻ nhỏ, mất điện.",
        vulnerableTags: ["Người già", "Trẻ nhỏ", "Mất điện"],
        rawMessage: "Nhà chị Nguyễn Thị Lan 5 người ở xã Ea Kao, TP. Buôn Ma Thuột, Đắk Lắk ngập sâu tới ngực, có bà cụ 78 tuổi và 2 con nhỏ.",
        quota: { noodles: 3, water: 3, lifejackets: 5, medicine: 1 },
        received: { noodles: 1, water: 1, lifejackets: 1, medicine: 0 },
        lat: 12.625,
        lng: 108.062,
        claimedBy: null,
        status: "ACTIVE",
        createdAt: new Date(now - 95 * min).toISOString(),
        history: [
          {
            at: new Date(now - 50 * min).toISOString(),
            team: "Đội xuồng Buôn Ma Thuột",
            items: { noodles: 1, water: 1, lifejackets: 1, medicine: 0 },
            note: "Chuyển tạm đợt đầu"
          }
        ]
      },
      {
        id: "CB-102",
        name: "Hộ ông Võ Văn Minh",
        phone: "0905 312 448",
        address: "Xã Yang Reh, huyện Krông Bông, Đắk Lắk",
        area: "Đắk Lắk",
        zoneId: "dak_lak",
        peopleCount: 4,
        level: "RED",
        levelReason: "Nước chảy xiết cô lập, có người bệnh nằm liệt giường, hết thuốc.",
        vulnerableTags: ["Người bệnh", "Cô lập"],
        rawMessage: "Ông Võ Văn Minh, 4 người xã Yang Reh, Krông Bông, Đắk Lắk đang bị cô lập hoàn toàn.",
        quota: { noodles: 2, water: 2, lifejackets: 4, medicine: 1 },
        received: { noodles: 0, water: 0, lifejackets: 0, medicine: 0 },
        lat: 12.482,
        lng: 108.342,
        claimedBy: {
          team: "Đội xuồng Tình nguyện Krông Bông",
          at: new Date(now - 14 * min).toISOString(),
          eta: "Dự kiến tới trong ~25 phút"
        },
        status: "ACTIVE",
        createdAt: new Date(now - 68 * min).toISOString(),
        history: []
      },
      {
        id: "CB-103",
        name: "Điểm tránh lũ Thôn 4 Ea Kar",
        phone: "0912 778 901",
        address: "Thị trấn Ea Kar, huyện Ea Kar, Đắk Lắk",
        area: "Đắk Lắk",
        zoneId: "dak_lak",
        peopleCount: 8,
        level: "YELLOW",
        levelReason: "Thiếu mì tôm, nước uống và thuốc cơ bản cho 8 người tạm trú.",
        vulnerableTags: ["Trẻ nhỏ", "Thiếu lương thực"],
        rawMessage: "Điểm tạm trú Ea Kar, Đắk Lắk hiện có 8 người già và trẻ nhỏ tránh lũ.",
        quota: { noodles: 4, water: 4, lifejackets: 0, medicine: 2 },
        received: { noodles: 2, water: 2, lifejackets: 0, medicine: 1 },
        lat: 12.795,
        lng: 108.485,
        claimedBy: null,
        status: "ACTIVE",
        createdAt: new Date(now - 140 * min).toISOString(),
        history: [
          {
            at: new Date(now - 85 * min).toISOString(),
            team: "Hội Chữ thập đỏ Ea Kar",
            items: { noodles: 2, water: 2, lifejackets: 0, medicine: 1 },
            note: "Hỗ trợ đợt 1"
          }
        ]
      },
      {
        id: "CB-104",
        name: "Hộ bà Trần Thị Thu Hà",
        phone: "0944 219 630",
        address: "Xã Duy Trinh, huyện Duy Xuyên, Quảng Nam",
        area: "Quảng Nam",
        zoneId: "quang_nam_ngai",
        peopleCount: 5,
        level: "YELLOW",
        levelReason: "Gần đủ định mức (5/6 phần), còn thiếu 1 thùng nước sạch.",
        vulnerableTags: ["Người già", "Gần đủ định mức"],
        rawMessage: "Nhà bà Trần Thị Thu Hà 5 người ở Duy Xuyên, Quảng Nam còn thiếu 1 thùng nước sạch.",
        quota: { noodles: 3, water: 3, lifejackets: 0, medicine: 0 },
        received: { noodles: 3, water: 2, lifejackets: 0, medicine: 0 },
        lat: 15.822,
        lng: 108.234,
        claimedBy: null,
        status: "ACTIVE",
        createdAt: new Date(now - 115 * min).toISOString(),
        history: [
          {
            at: new Date(now - 70 * min).toISOString(),
            team: "Nhóm Thiện nguyện Buôn Hồ",
            items: { noodles: 3, water: 2, lifejackets: 0, medicine: 0 },
            note: "Đã trao tận tay 3 thùng mì, 2 thùng nước"
          }
        ]
      },
      {
        id: "CB-105",
        name: "Gia đình anh Nguyễn Quốc Bảo",
        phone: "0977 503 118",
        address: "Xã Vinh Mỹ, huyện Phú Lộc, Thừa Thiên Huế",
        area: "Thừa Thiên Huế",
        zoneId: "hue_da_nang",
        peopleCount: 3,
        level: "YELLOW",
        levelReason: "Đường ngập chia cắt, thiếu mì tôm và nước uống.",
        vulnerableTags: ["Thiếu nước sạch"],
        rawMessage: "Anh Nguyễn Quốc Bảo, 3 người ở Phú Lộc, Thừa Thiên Huế cần hỗ trợ mì tôm và nước uống.",
        quota: { noodles: 2, water: 2, lifejackets: 0, medicine: 0 },
        received: { noodles: 0, water: 0, lifejackets: 0, medicine: 0 },
        lat: 16.265,
        lng: 107.882,
        claimedBy: null,
        status: "ACTIVE",
        createdAt: new Date(now - 55 * min).toISOString(),
        history: []
      },
      {
        id: "CB-106",
        name: "Hộ cô Lê Thị Hồng Nhung",
        phone: "0961 884 205",
        address: "Xã Cẩm Mỹ, huyện Cẩm Xuyên, Hà Tĩnh",
        area: "Hà Tĩnh",
        zoneId: "ha_tinh_nghe_an",
        peopleCount: 3,
        level: "GREEN",
        levelReason: "Nước đã rút, cần hỗ trợ nước sạch ổn định sau lũ.",
        vulnerableTags: ["Hỗ trợ sau lũ"],
        rawMessage: "Hộ cô Lê Thị Hồng Nhung 3 người ở Cẩm Xuyên, Hà Tĩnh cần nước sạch.",
        quota: { noodles: 2, water: 2, lifejackets: 0, medicine: 0 },
        received: { noodles: 1, water: 0, lifejackets: 0, medicine: 0 },
        lat: 18.235,
        lng: 106.002,
        claimedBy: null,
        status: "ACTIVE",
        createdAt: new Date(now - 210 * min).toISOString(),
        history: [
          {
            at: new Date(now - 120 * min).toISOString(),
            team: "Đoàn Thanh niên Đắk Lắk",
            items: { noodles: 1, water: 0, lifejackets: 0, medicine: 0 },
            note: "Gửi trước 1 thùng mì"
          }
        ]
      }
    ];

    // 1 ca lịch sử đã nhận đủ định mức để demo ngay Scenario 4
    const historyCases = [
      {
        id: "CB-098",
        name: "Gia đình ông Hồ Văn Dần",
        phone: "0914 888 222",
        address: "Xã Quảng Phú, huyện Cư M'gar, Đắk Lắk",
        area: "Đắk Lắk",
        zoneId: "dak_lak",
        peopleCount: 4,
        level: "YELLOW",
        levelReason: "Đã nhận đủ 100% định mức nhu yếu phẩm cho 4 người.",
        vulnerableTags: ["Đã đủ định mức"],
        rawMessage: "Gia đình ông Hồ Văn Dần 4 người ở Cư M'gar, Đắk Lắk cần hỗ trợ mì tôm và nước sạch.",
        quota: { noodles: 2, water: 2, lifejackets: 0, medicine: 1 },
        received: { noodles: 2, water: 2, lifejackets: 0, medicine: 1 },
        lat: 12.835,
        lng: 108.095,
        claimedBy: null,
        status: "COMPLETED",
        createdAt: new Date(now - 300 * min).toISOString(),
        completedAt: new Date(now - 150 * min).toISOString(),
        completedReason: "Đã nhận đủ định mức từ đoàn thiện nguyện",
        history: [
          {
            at: new Date(now - 150 * min).toISOString(),
            team: "Đoàn Cứu trợ Quảng Trị Thương",
            items: { noodles: 2, water: 2, lifejackets: 0, medicine: 1 },
            note: "Bàn giao đủ 2 thùng mì, 2 thùng nước, 1 túi thuốc"
          }
        ]
      }
    ];

    return {
      activeCases: sortActiveCases(activeCases),
      historyCases,
      stats: {
        blockedDuplicates: 0
      },
      nextIdNumber: 107
    };
  }

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = buildSeedState();
        saveState(seed);
        return seed;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.activeCases) || !Array.isArray(parsed.historyCases)) {
        const seed = buildSeedState();
        saveState(seed);
        return seed;
      }
      parsed.activeCases = sortActiveCases(parsed.activeCases);
      parsed.stats = parsed.stats || { blockedDuplicates: 0 };
      parsed.nextIdNumber = Number(parsed.nextIdNumber) || 200;
      return parsed;
    } catch (_err) {
      return buildSeedState();
    }
  }

  function saveState(state) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Ignore storage quota errors gracefully
    }
  }

  function getApiKey() {
    try {
      return (global.localStorage.getItem(API_KEY_STORAGE) || "").trim();
    } catch (_err) {
      return "";
    }
  }

  function setApiKey(key) {
    try {
      const clean = String(key || "").trim();
      if (clean) {
        global.localStorage.setItem(API_KEY_STORAGE, clean);
      } else {
        global.localStorage.removeItem(API_KEY_STORAGE);
      }
    } catch (_err) {
      // Ignore storage errors
    }
  }

  function generateId(state) {
    const num = Number(state.nextIdNumber) || 107;
    state.nextIdNumber = num + 1;
    return "CB-" + String(num);
  }

  function formatRelativeTime(isoString) {
    const time = new Date(isoString).getTime();
    if (!Number.isFinite(time)) return "Vừa xong";
    const diffSec = Math.max(0, Math.floor((Date.now() - time) / 1000));
    if (diffSec < 60) return "Vừa xong";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return diffMin + " phút trước";
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return diffHour + " giờ trước";
    const diffDay = Math.floor(diffHour / 24);
    return diffDay + " ngày trước";
  }

  function formatClockTime(isoString) {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "";
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    return hh + ":" + mm + " · " + dd + "/" + mo;
  }

  global.CareBridgeData = {
    STORAGE_KEY,
    API_KEY_STORAGE,
    ITEM_META,
    ITEM_KEYS,
    LEVEL_META,
    DAKLAK_ZONES,
    QUICK_SCENARIOS,
    resolveCoordinates,
    resolveZoneId,
    haversineKm,
    calculateQuota,
    sumItems,
    getQuotaStats,
    sortActiveCases,
    stripVietnamese,
    normalizePhone,
    buildSeedState,
    loadState,
    saveState,
    getApiKey,
    setApiKey,
    generateId,
    formatRelativeTime,
    formatClockTime
  };
})(window);
