/* CareBridge AI – Optimal relief allocator (strictly enforces quota & priority) */
(function (global) {
  "use strict";

  const Data = global.CareBridgeData;

  function computeAllocationPlan(state, stockInput, options) {
    const opts = options || {};
    const skipClaimed = Boolean(opts.skipClaimed);
    const stock = {};
    Data.ITEM_KEYS.forEach((k) => {
      stock[k] = Math.max(0, Math.floor(Number(stockInput[k]) || 0));
    });

    const sortedActive = Data.sortActiveCases(state.activeCases);
    const plan = [];
    const skippedFull = [];
    const skippedClaimed = [];
    const skippedNoNeed = [];
    const leftover = Object.assign({}, stock);

    let totalUnitsAllocated = 0;

    for (const record of sortedActive) {
      const qs = Data.getQuotaStats(record);

      // Tuyệt đối không phân bổ cho hộ đã đủ định mức
      if (qs.isFull) {
        skippedFull.push(record);
        continue;
      }

      // Tránh 2 đoàn cùng chạy trùng vào 1 điểm đang có đoàn tiếp cận
      if (skipClaimed && record.claimedBy && record.claimedBy.team) {
        skippedClaimed.push(record);
        continue;
      }

      const assigned = { noodles: 0, water: 0, lifejackets: 0, medicine: 0 };
      let assignedTotal = 0;

      Data.ITEM_KEYS.forEach((key) => {
        const need = qs.remaining[key];
        if (need > 0 && leftover[key] > 0) {
          const give = Math.min(need, leftover[key]);
          assigned[key] = give;
          leftover[key] -= give;
          assignedTotal += give;
        }
      });

      if (assignedTotal > 0) {
        const afterReceived = {};
        Data.ITEM_KEYS.forEach((key) => {
          afterReceived[key] = (qs.received[key] || 0) + assigned[key];
        });
        const afterTotal = Data.sumItems(afterReceived);
        const willComplete = afterTotal >= qs.totalQuota;

        plan.push({
          caseId: record.id,
          name: record.name,
          address: record.address,
          level: record.level,
          phone: record.phone,
          assigned,
          assignedTotal,
          beforeReceived: qs.totalReceived,
          afterReceived: afterTotal,
          totalQuota: qs.totalQuota,
          willComplete,
          claimedBy: record.claimedBy || null
        });

        totalUnitsAllocated += assignedTotal;
      } else {
        skippedNoNeed.push(record);
      }
    }

    return {
      initialStock: stock,
      leftover,
      plan,
      totalUnitsAllocated,
      householdsAssisted: plan.length,
      willCompleteCount: plan.filter((p) => p.willComplete).length,
      skippedFullCount: skippedFull.length,
      skippedClaimedCount: skippedClaimed.length,
      skippedNoNeedCount: skippedNoNeed.length,
      completedHistoryCount: state.historyCases.length
    };
  }

  function applyAllocationPlan(state, proposal, teamName, origin) {
    const cleanTeam = String(teamName || "").trim() || "Đoàn thiện nguyện";
    const cleanOrigin = String(origin || "").trim();
    const teamLabel = cleanOrigin ? cleanTeam + " (" + cleanOrigin + ")" : cleanTeam;
    const nowIso = new Date().toISOString();

    let updatedCount = 0;
    let autoCompletedCount = 0;
    const stillActive = [];
    const newlyCompleted = [];

    const planMap = new Map();
    proposal.plan.forEach((p) => planMap.set(p.caseId, p));

    for (const record of state.activeCases) {
      const entry = planMap.get(record.id);
      if (!entry) {
        stillActive.push(record);
        continue;
      }

      const qsBefore = Data.getQuotaStats(record);
      if (qsBefore.isFull) {
        stillActive.push(record);
        continue;
      }

      const nextReceived = Object.assign({}, record.received);
      const appliedItems = { noodles: 0, water: 0, lifejackets: 0, medicine: 0 };

      Data.ITEM_KEYS.forEach((k) => {
        const cap = qsBefore.quota[k] || 0;
        const curr = Math.max(0, Number(nextReceived[k]) || 0);
        const add = Math.max(0, Math.min(cap - curr, Number(entry.assigned[k]) || 0));
        nextReceived[k] = curr + add;
        appliedItems[k] = add;
      });

      const updatedRecord = Object.assign({}, record, {
        received: nextReceived,
        history: (record.history || []).concat([
          {
            at: nowIso,
            team: teamLabel,
            items: appliedItems,
            note: "Phân bổ tự động từ mục Chia hàng cứu trợ"
          }
        ])
      });

      updatedCount += 1;
      const qsAfter = Data.getQuotaStats(updatedRecord);
      if (qsAfter.isFull) {
        updatedRecord.status = "COMPLETED";
        updatedRecord.claimedBy = null;
        updatedRecord.completedAt = nowIso;
        updatedRecord.completedReason = "Đã nhận đủ 100% định mức (" + teamLabel + ")";
        newlyCompleted.unshift(updatedRecord);
        autoCompletedCount += 1;
      } else {
        stillActive.push(updatedRecord);
      }
    }

    state.activeCases = Data.sortActiveCases(stillActive);
    state.historyCases = newlyCompleted.concat(state.historyCases);

    return {
      updatedCount,
      autoCompletedCount,
      newlyCompletedNames: newlyCompleted.map((c) => c.name)
    };
  }

  global.CareBridgeAllocator = {
    computeAllocationPlan,
    applyAllocationPlan
  };
})(window);
