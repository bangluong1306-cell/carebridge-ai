/* CareBridge AI – Smart simulation parser, Gemini 2.5 Flash client & duplicate/quota guard */
(function (global) {
  "use strict";

  const Data = global.CareBridgeData;

  const PROVINCES = [
    "Quảng Trị",
    "Thừa Thiên Huế",
    "Huế",
    "Quảng Bình",
    "Quảng Nam",
    "Đà Nẵng",
    "Hà Tĩnh",
    "Nghệ An",
    "Quảng Ngãi",
    "Bình Định",
    "Phú Yên"
  ];

  function extractPhone(text) {
    const match = String(text || "").match(/(?:\+84|0)[\s.\-]?[0-9]{2,3}[\s.\-]?[0-9]{3}[\s.\-]?[0-9]{3,4}/);
    if (!match) return "";
    const digits = match[0].replace(/\D/g, "");
    const normalized = digits.startsWith("84") ? "0" + digits.slice(2) : digits;
    if (normalized.length === 10) {
      return normalized.slice(0, 4) + " " + normalized.slice(4, 7) + " " + normalized.slice(7);
    }
    return normalized;
  }

  function extractPeopleCount(text) {
    const norm = String(text || "");
    const m = norm.match(/(\d{1,2})\s*(?:người|khẩu|nhân khẩu|thành viên|mạng)/i);
    if (m) return Math.max(1, Math.min(50, parseInt(m[1], 10)));
    return 4;
  }

  function extractName(text) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    const patterns = [
      /(?:^|[\s.,!;:()])((?:gia đình|hộ|nhà)\s+(?:ông|bà|anh|chị|cô|chú|bác|cụ)\s+[A-Za-zÀ-ỹĐđ]+(?:\s+[A-Za-zÀ-ỹĐđ]+){1,4})/iu,
      /(?:^|[\s.,!;:()])((?:ông|bà|anh|chị|cô|chú|bác|cụ)\s+[A-Za-zÀ-ỹĐđ]+(?:\s+[A-Za-zÀ-ỹĐđ]+){1,4})/iu,
      /(?:họ tên|tên|người gửi)[:\s]+([A-Za-zÀ-ỹĐđ]+(?:\s+[A-Za-zÀ-ỹĐđ]+){1,4})/iu
    ];

    for (const pat of patterns) {
      const m = clean.match(pat);
      if (m && m[1]) {
        const candidate = m[1].trim();
        // Trim trailing lowercase Vietnamese connector words if matched past name
        const stopWords = new Set([
          "ở", "tại", "vẫn", "đang", "nhờ", "cần", "bị", "bên", "có", "và", "gần",
          "trong", "ngoài", "đã", "sắp", "rất", "hiện", "xin", "gọi", "liên", "hệ",
          "sđt", "sdt", "người", "số", "thôn", "xã", "xóm", "khu", "huyện", "tỉnh",
          "nước", "báo", "mới", "cho", "giúp", "với"
        ]);
        const words = candidate.split(/\s+/);
        const kept = [];
        for (let i = 0; i < words.length; i += 1) {
          const w = words[i];
          const wl = w.toLowerCase();
          if (i >= 2 && stopWords.has(wl)) break;
          if (i >= 4 && !/^[A-ZÀ-ỸĐ]/u.test(w)) break;
          kept.push(w);
        }
        const cleaned = kept.join(" ").replace(/[,.;:]+$/, "").trim();
        if (cleaned) {
          return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
        }
      }
    }

    const short = clean.slice(0, 42).trim();
    return short ? "Hộ dân cần hỗ trợ (" + short + (clean.length > 42 ? "…" : "") + ")" : "Hộ dân cần hỗ trợ";
  }

  function extractAddress(text) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    const masked = clean.replace(/\b(TP|TX|TT)\.\s*/gi, "$1__DOT__ ");
    const addrMatch = masked.match(
      /(?:ở|tại|địa chỉ[:\s]*)\s+([^!;]+?(?:Quảng Trị|Thừa Thiên Huế|Huế|Quảng Bình|Quảng Nam|Đà Nẵng|Hà Tĩnh|Nghệ An|Quảng Ngãi|Bình Định|Phú Yên))/iu
    );
    if (addrMatch && addrMatch[1]) {
      return addrMatch[1].replace(/__DOT__/g, ".").trim().replace(/^[,\s]+/, "");
    }

    const chunkMatch = masked.match(/((?:thôn|xóm|tổ|khu phố|ấp|xã|phường|huyện|thị xã)[^!;]{5,95})/iu);
    if (chunkMatch && chunkMatch[1]) {
      return chunkMatch[1].replace(/__DOT__/g, ".").trim().replace(/[.,;]+$/, "");
    }

    return "Khu vực chưa ghi rõ địa chỉ (cần xác minh qua SĐT)";
  }

  function detectProvince(text) {
    const lower = Data.stripVietnamese(text);
    for (const p of PROVINCES) {
      if (lower.includes(Data.stripVietnamese(p))) {
        return p === "Huế" ? "Thừa Thiên Huế" : p;
      }
    }
    return "Miền Trung";
  }

  function simulateAnalyze(text) {
    const raw = String(text || "").trim();
    const norm = Data.stripVietnamese(raw);

    const hasRoofTrap = /(noc nha|mai nha|mai ton|mac ket|ket tren|ngap sau|ngap toi nguc|ngap qua dau|cuon troi|co lap|chay xiet|xuong cuu ho|cuu khan cap|cau cuu khan|so cuu|nguy kich)/.test(norm);
    const hasElderly = /(nguoi gia|cu gia|ong cu|ba cu|lon tuoi|[789]\d\s*tuoi|tren\s*[67]\d\s*tuoi)/.test(norm);
    const hasChildren = /(tre nho|tre em|so sinh|em be|con nho|nhi dong|phu nu mang thai|ba bau)/.test(norm);
    const hasSick = /(nguoi benh|tai bien|huyet ap|liet|dau om|sot|bi thuong|het thuoc|cap cuu|tho oxy)/.test(norm);
    const hasPowerLoss = /(mat dien|cup dien|mat lien lac|het pin|sap het pin|con \d+% pin|mat song)/.test(norm);
    const hasAfterFlood = /(nuoc da rut|sau lu|don dep|on dinh sau lu|het mua|rut khoi nha)/.test(norm);
    const hasEssentials = /(mi tom|luong thuc|gao|nuoc sach|nuoc uong|nhu yeu pham|thieu do an|het do an|sua|chao)/.test(norm);
    const needsLifejacket = /(ao phao|xuong|thuyen|phao|ngap sau|mac ket|chay xiet)/.test(norm);
    const needsMedicine = /(thuoc|y te|bang gac|cam sot|tai bien|huyet ap|dau om|bi thuong)/.test(norm);

    const vulnerableTags = [];
    if (hasRoofTrap) vulnerableTags.push("Ngập sâu / Mắc kẹt");
    if (hasElderly) vulnerableTags.push("Người già");
    if (hasChildren) vulnerableTags.push("Trẻ nhỏ / Bầu");
    if (hasSick) vulnerableTags.push("Người bệnh");
    if (hasPowerLoss) vulnerableTags.push("Mất điện / Sắp hết pin");
    if (!vulnerableTags.length && hasEssentials) vulnerableTags.push("Thiếu nhu yếu phẩm");
    if (!vulnerableTags.length && hasAfterFlood) vulnerableTags.push("Hỗ trợ sau lũ");

    // Điểm rủi ro sinh mạng thực tế
    let riskScore = 0;
    if (hasRoofTrap) riskScore += 5;
    if (hasElderly) riskScore += 2;
    if (hasChildren) riskScore += 2;
    if (hasSick) riskScore += 3;
    if (hasPowerLoss) riskScore += 2;

    let level = "YELLOW";
    let levelReason = "Cần bổ sung nhu yếu phẩm cơ bản (mì tôm, nước sạch, thuốc thông thường).";

    if (hasRoofTrap || riskScore >= 6) {
      level = "RED";
      const reasons = [];
      if (hasRoofTrap) reasons.push("ngập sâu/mắc kẹt nguy hiểm");
      if (hasElderly) reasons.push("có người già");
      if (hasChildren) reasons.push("có trẻ nhỏ");
      if (hasSick) reasons.push("có người bệnh");
      if (hasPowerLoss) reasons.push("mất điện/nguy cơ mất liên lạc");
      levelReason = "Ưu tiên cứu hộ sinh mạng ngay: " + (reasons.length ? reasons.join(", ") : "tình huống khẩn cấp") + ".";
    } else if (hasAfterFlood && !hasEssentials && riskScore < 3) {
      level = "GREEN";
      levelReason = "Nước đã rút, ưu tiên hỗ trợ ổn định sinh hoạt sau lũ.";
    } else if (hasAfterFlood && hasEssentials && riskScore === 0) {
      level = "YELLOW";
      levelReason = "Nước đã rút nhưng còn thiếu lương thực, nước sạch thiết yếu.";
    }

    const name = extractName(raw);
    const phone = extractPhone(raw);
    const address = extractAddress(raw);
    const area = detectProvince(raw);
    const peopleCount = extractPeopleCount(raw);
    const quota = Data.calculateQuota(peopleCount, level, {
      needsLifejacket,
      needsMedicine,
      hasElderly,
      hasSick,
      hasChildren
    });

    return {
      source: "SIMULATION",
      sourceLabel: "Phân tích mô phỏng thông minh",
      name,
      phone,
      address,
      area,
      peopleCount,
      level,
      levelReason,
      vulnerableTags,
      quota,
      rawMessage: raw
    };
  }

  async function callGeminiAnalyze(text, apiKey) {
    const endpoint =
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" +
      encodeURIComponent(apiKey);

    const prompt = [
      "Bạn là hệ thống điều phối cứu trợ lũ lụt miền Trung Việt Nam (CareBridge AI).",
      "Hãy phân tích tin cầu cứu sau đây và trả về DUY NHẤT 1 đối tượng JSON hợp lệ (không markdown, không giải thích thêm):",
      "{",
      '  "name": "Tên hộ dân/người gửi (ví dụ: Gia đình ông Lê Văn Dũng)",',
      '  "phone": "Số điện thoại nếu có, ngược lại chuỗi rỗng",',
      '  "address": "Địa chỉ chi tiết (thôn, xã, huyện, tỉnh)",',
      '  "area": "Tên tỉnh/thành phố (ví dụ: Quảng Trị)",',
      '  "peopleCount": 4,',
      '  "level": "RED" | "YELLOW" | "GREEN",',
      '  "levelReason": "Lý do ngắn gọn 1 câu dựa trên yếu tố sinh mạng thực tế (ngập sâu/mắc kẹt, người già/trẻ em/người bệnh, mất điện/mất liên lạc)",',
      '  "vulnerableTags": ["mảng tối đa 4 nhãn ngắn"],',
      '  "needsLifejacket": true/false,',
      '  "needsMedicine": true/false',
      "}",
      "Quy tắc phân loại level:",
      "- RED: nguy cơ sinh mạng thực sự (ngập sâu, mắc kẹt mái nhà/nóc nhà, cô lập, người già/trẻ nhỏ/người bệnh nặng trong vùng ngập, mất điện sắp hết pin).",
      "- YELLOW: thiếu nhu yếu phẩm cơ bản (mì tôm, nước sạch, thuốc thông thường), an toàn tạm thời.",
      "- GREEN: hỗ trợ dọn dẹp, ổn định đời sống sau lũ.",
      "",
      "Tin cầu cứu:",
      text
    ].join("\n");

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json"
        }
      })
    });

    if (!response.ok) {
      throw new Error("Gemini API trả về mã lỗi " + response.status);
    }

    const payload = await response.json();
    const rawText =
      payload &&
      payload.candidates &&
      payload.candidates[0] &&
      payload.candidates[0].content &&
      payload.candidates[0].content.parts &&
      payload.candidates[0].content.parts[0] &&
      payload.candidates[0].content.parts[0].text;

    if (!rawText) {
      throw new Error("Không nhận được dữ liệu JSON từ Gemini");
    }

    const jsonText = rawText.trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(jsonText);

    const level = ["RED", "YELLOW", "GREEN"].includes(parsed.level) ? parsed.level : "YELLOW";
    const peopleCount = Math.max(1, Math.min(50, Number(parsed.peopleCount) || extractPeopleCount(text)));
    const quota = Data.calculateQuota(peopleCount, level, {
      needsLifejacket: Boolean(parsed.needsLifejacket),
      needsMedicine: Boolean(parsed.needsMedicine)
    });

    return {
      source: "GEMINI",
      sourceLabel: "Gemini 2.5 Flash",
      name: String(parsed.name || extractName(text)).trim(),
      phone: String(parsed.phone || extractPhone(text)).trim(),
      address: String(parsed.address || extractAddress(text)).trim(),
      area: String(parsed.area || detectProvince(text)).trim(),
      peopleCount,
      level,
      levelReason: String(parsed.levelReason || "Đã phân tích theo yếu tố an toàn thực tế.").trim(),
      vulnerableTags: Array.isArray(parsed.vulnerableTags) ? parsed.vulnerableTags.slice(0, 4).map(String) : [],
      quota,
      rawMessage: text
    };
  }

  function extractCoreName(name) {
    return Data.stripVietnamese(name)
      .replace(/\b(gia dinh|ho|nha|ong|ba|anh|chi|co|chu|bac|cu|diem|tranh lu)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tokenOverlapScore(a, b) {
    const setA = new Set(Data.stripVietnamese(a).split(/[^a-z0-9]+/).filter((w) => w.length >= 2));
    const setB = new Set(Data.stripVietnamese(b).split(/[^a-z0-9]+/).filter((w) => w.length >= 2));
    if (!setA.size || !setB.size) return 0;
    let common = 0;
    setA.forEach((w) => {
      if (setB.has(w)) common += 1;
    });
    return common / Math.min(setA.size, setB.size);
  }

  function findMatchingCase(candidate, state) {
    const all = [
      ...state.activeCases.map((c) => ({ record: c, bucket: "ACTIVE" })),
      ...state.historyCases.map((c) => ({ record: c, bucket: "HISTORY" }))
    ];

    const candPhone = Data.normalizePhone(candidate.phone);
    const candName = extractCoreName(candidate.name);

    for (const entry of all) {
      const rec = entry.record;
      const recPhone = Data.normalizePhone(rec.phone);

      // 1. Trùng số điện thoại chính xác
      if (candPhone && recPhone && candPhone.length >= 9 && candPhone === recPhone) {
        return { match: rec, bucket: entry.bucket, reason: "Trùng số điện thoại (" + rec.phone + ")" };
      }

      // 2. Trùng tên hộ dân + khu vực/địa chỉ gần giống
      const recName = extractCoreName(rec.name);
      if (candName && recName && candName.length >= 6 && (candName === recName || tokenOverlapScore(candName, recName) >= 0.85)) {
        const addrScore = tokenOverlapScore(candidate.address, rec.address);
        if (addrScore >= 0.5) {
          return { match: rec, bucket: entry.bucket, reason: "Trùng tên hộ dân và địa chỉ tương đồng" };
        }
      }
    }

    return null;
  }

  async function analyzeAndCheck(text, state) {
    const apiKey = Data.getApiKey();
    let analysis;
    let fallbackWarning = "";

    if (apiKey) {
      try {
        analysis = await callGeminiAnalyze(text, apiKey);
      } catch (err) {
        fallbackWarning =
          "Không gọi được Gemini API (" +
          (err && err.message ? err.message : "lỗi kết nối") +
          "). Hệ thống đã tự chuyển sang Chế độ mô phỏng thông minh.";
        analysis = simulateAnalyze(text);
      }
    } else {
      analysis = simulateAnalyze(text);
    }

    const found = findMatchingCase(analysis, state);
    if (!found) {
      return {
        outcome: "NEW",
        analysis,
        fallbackWarning
      };
    }

    const quotaStats = Data.getQuotaStats(found.match);
    if (found.bucket === "HISTORY" || quotaStats.isFull) {
      return {
        outcome: "OVER_QUOTA",
        analysis,
        match: found.match,
        bucket: found.bucket,
        matchReason: found.reason,
        quotaStats,
        fallbackWarning
      };
    }

    return {
      outcome: "DUPLICATE",
      analysis,
      match: found.match,
      bucket: found.bucket,
      matchReason: found.reason,
      quotaStats,
      fallbackWarning
    };
  }

  global.CareBridgeAnalyzer = {
    simulateAnalyze,
    findMatchingCase,
    analyzeAndCheck
  };
})(window);
