(function attachSubsidyDistributionGenerator(root) {
  const PROB_TOTAL_UNITS = 1000000; // 100.0000%
  const DEFAULT_COUNT = 5;

  function gcd(a, b) {
    a = Math.abs(a);
    b = Math.abs(b);
    while (b) {
      const t = a % b;
      a = b;
      b = t;
    }
    return a || 1;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function parseAmountCents(value) {
    const raw = String(value || "").trim();
    if (!/^\d{1,5}(\.\d{0,2})?$/.test(raw)) return null;
    const parts = raw.split(".");
    const yuan = Number(parts[0]);
    const cents = Number((parts[1] || "").padEnd(2, "0"));
    return yuan * 100 + cents;
  }

  function parseProbabilityUnits(value) {
    const raw = String(value || "").trim().replace("%", "");
    if (!/^\d{1,3}(\.\d{0,4})?$/.test(raw)) return null;
    const parts = raw.split(".");
    const whole = Number(parts[0]);
    const fraction = Number((parts[1] || "").padEnd(4, "0"));
    const units = whole * 10000 + fraction;
    return units <= PROB_TOTAL_UNITS ? units : null;
  }

  function formatAmount(cents) {
    return (cents / 100).toFixed(2);
  }

  function formatProbability(units) {
    return (units / 10000).toFixed(4);
  }

  function sortItemsByAmountAsc(items) {
    return items
      .map((item, index) => ({ item, index, amount: parseAmountCents(item.amount) }))
      .sort((left, right) => {
        if (left.amount == null && right.amount == null) return left.index - right.index;
        if (left.amount == null) return 1;
        if (right.amount == null) return -1;
        if (left.amount !== right.amount) return left.amount - right.amount;
        return left.index - right.index;
      })
      .map(entry => entry.item);
  }

  function createCandidateAmounts(minCents, maxCents, averageCents, seed, count) {
    const variant = seed % 3;
    const salt = Math.floor(seed / 3) % 5;
    const belowSpan = averageCents - minCents;
    const aboveSpan = maxCents - averageCents;
    const internalSet = new Set();

    const profiles = [
      [
        minCents + belowSpan * (0.18 + salt * 0.03),
        minCents + belowSpan * (0.58 + salt * 0.025),
        averageCents + aboveSpan * (0.06 + salt * 0.018),
        averageCents + aboveSpan * (0.16 + salt * 0.02)
      ],
      [
        minCents + belowSpan * (0.34 + salt * 0.035),
        averageCents + aboveSpan * (0.08 + salt * 0.02),
        averageCents + aboveSpan * (0.22 + salt * 0.025),
        minCents + (maxCents - minCents) * (0.42 + salt * 0.035)
      ],
      [
        minCents + belowSpan * (0.08 + salt * 0.025),
        averageCents + aboveSpan * (0.04 + salt * 0.012),
        averageCents + aboveSpan * (0.32 + salt * 0.03),
        averageCents + aboveSpan * (0.52 + salt * 0.025)
      ]
    ];

    function addAmount(value) {
      const cents = clamp(Math.round(value), minCents + 1, maxCents - 1);
      if (cents !== averageCents) internalSet.add(cents);
    }

    profiles[variant].forEach(addAmount);
    for (let offset = 1; internalSet.size < count - 2 && offset < maxCents - minCents; offset += 1) {
      addAmount(averageCents - offset);
      addAmount(averageCents + offset);
    }

    return [minCents, ...[...internalSet].sort((a, b) => a - b).slice(0, count - 2), maxCents];
  }

  function solveProbabilities(amounts, averageCents, variant) {
    const lowIndex = amounts.findIndex(amount => amount < averageCents);
    const highIndex = amounts.length - 1;
    if (lowIndex < 0 || amounts[highIndex] <= averageCents) {
      throw new Error("金额组合需同时包含低于和高于平均单补的档位");
    }

    const fixedIndices = amounts
      .map((_, index) => index)
      .filter(index => index !== lowIndex && index !== highIndex);

    if (fixedIndices.length === 0) {
      const lowAmount = amounts[lowIndex];
      const highAmount = amounts[highIndex];
      const denominator = highAmount - lowAmount;
      const highProbabilityNumerator = (averageCents - lowAmount) * PROB_TOTAL_UNITS;
      if (highProbabilityNumerator % denominator !== 0) {
        throw new Error("当前上下限与平均单补无法生成2档精确概率，请调整任一目标值");
      }
      const highProbability = highProbabilityNumerator / denominator;
      const lowProbability = PROB_TOTAL_UNITS - highProbability;
      if (lowProbability <= 0 || highProbability <= 0) {
        throw new Error("2档配置的平均单补需严格位于上下限之间");
      }
      const probabilities = Array(amounts.length).fill(0);
      probabilities[lowIndex] = lowProbability;
      probabilities[highIndex] = highProbability;
      return probabilities;
    }

    const templates = [
      [
        [300000, 210000, 60000],
        [260000, 180000, 45000],
        [220000, 150000, 35000]
      ],
      [
        [260000, 150000, 90000],
        [220000, 120000, 70000],
        [180000, 100000, 50000]
      ],
      [
        [90000, 80000, 130000],
        [70000, 60000, 100000],
        [50000, 45000, 80000]
      ]
    ];

    const lowAmount = amounts[lowIndex];
    const highAmount = amounts[highIndex];
    const denominator = highAmount - lowAmount;

    for (const template of templates[variant]) {
      for (const adjustIndex of [0, 1, 2]) {
        for (const direction of [1, -1]) {
          for (let delta = 0; delta <= denominator; delta += 1) {
            const probabilities = Array(amounts.length).fill(0);
            fixedIndices.forEach((index, fixedPosition) => {
              const baseValue = template[fixedPosition] || 1;
              probabilities[index] = Math.max(1, baseValue + (fixedPosition === adjustIndex ? direction * delta : 0));
            });

            const fixedTotal = probabilities.reduce((sum, value) => sum + value, 0);
            const fixedWeighted = probabilities.reduce((sum, value, index) => sum + value * amounts[index], 0);
            const remainingTotal = PROB_TOTAL_UNITS - fixedTotal;
            if (remainingTotal <= 1) continue;

            const remainingWeighted = averageCents * PROB_TOTAL_UNITS - fixedWeighted;
            const highProbabilityNumerator = remainingWeighted - lowAmount * remainingTotal;
            if (highProbabilityNumerator % denominator !== 0) continue;

            const highProbability = highProbabilityNumerator / denominator;
            const lowProbability = remainingTotal - highProbability;
            if (lowProbability <= 0 || highProbability <= 0) continue;

            probabilities[lowIndex] = lowProbability;
            probabilities[highIndex] = highProbability;

            const total = probabilities.reduce((sum, value) => sum + value, 0);
            const weighted = probabilities.reduce((sum, value, index) => sum + value * amounts[index], 0);
            if (total === PROB_TOTAL_UNITS && weighted === averageCents * PROB_TOTAL_UNITS) {
              return probabilities;
            }
          }
        }
      }
    }

    throw new Error("当前范围下未找到可用方案");
  }

  function generate(options) {
    const count = options.count == null ? DEFAULT_COUNT : Number(options.count);
    if (!Number.isInteger(count) || count < 2 || count > 5) {
      throw new Error("金额/概率档位数需为2至5组");
    }

    const minCents = parseAmountCents(options.minAmount);
    const maxCents = parseAmountCents(options.maxAmount);
    const averageCents = parseAmountCents(options.averageAmount);
    const seed = Number(options.seed || 0);

    if (minCents == null || maxCents == null || averageCents == null) {
      throw new Error("请输入有效金额，金额最多保留2位小数");
    }
    if (minCents >= maxCents) throw new Error("最高金额需大于最低金额");
    if (averageCents <= minCents || averageCents >= maxCents) {
      throw new Error("平均单补需在上下限之间");
    }
    if (maxCents - minCents < count - 1) {
      throw new Error(`金额范围过窄，无法生成${count}个不同金额档位`);
    }

    const variant = seed % 3;
    const amounts = createCandidateAmounts(minCents, maxCents, averageCents, seed, count);
    if (amounts.length !== count) {
      throw new Error(`金额范围过窄，无法生成${count}个不同金额档位`);
    }
    const probabilities = solveProbabilities(amounts, averageCents, variant);
    const items = sortItemsByAmountAsc(amounts.map((amount, index) => ({
      amount: formatAmount(amount),
      probability: formatProbability(probabilities[index])
    })));

    return {
      items,
      checks: recalculate(items),
      seed
    };
  }

  function rebalanceProbabilities(items, options) {
    if (!Array.isArray(items) || items.length < 2 || items.length > 5) {
      throw new Error("金额/概率档位数需为2至5组");
    }

    const config = typeof options === "object" ? options : { targetAverage: options };
    const amounts = items.map(item => parseAmountCents(item.amount));
    const averageCents = parseAmountCents(config.targetAverage);
    if (amounts.every(amount => amount != null) && averageCents != null) {
      for (let variant = 0; variant < 3; variant += 1) {
        try {
          const probabilities = solveProbabilities(amounts, averageCents, variant);
          return {
            items: items.map((item, index) => ({
              ...item,
              probability: formatProbability(probabilities[index])
            })),
            preservedAverage: true,
            adjustedAmounts: false
          };
        } catch (error) {
          // Try the next internal distribution profile before adjusting amounts.
        }
      }
    }

    if (items.length === 2 && amounts.every(amount => amount != null) && averageCents != null) {
      const lowIndex = amounts[0] < amounts[1] ? 0 : 1;
      const highIndex = lowIndex === 0 ? 1 : 0;

      for (let delta = 1; delta <= 10000; delta += 1) {
        const attempts = [
          [highIndex, delta],
          [lowIndex, -delta],
          [highIndex, -delta],
          [lowIndex, delta]
        ];
        for (const [index, adjustment] of attempts) {
          const candidateAmounts = amounts.slice();
          candidateAmounts[index] += adjustment;
          if (candidateAmounts[index] < 0 || candidateAmounts[index] > 9999999) continue;
          const minAmount = Math.min(...candidateAmounts);
          const maxAmount = Math.max(...candidateAmounts);
          if (averageCents <= minAmount || averageCents >= maxAmount) continue;
          try {
            const probabilities = solveProbabilities(candidateAmounts, averageCents, 0);
            return {
              items: sortItemsByAmountAsc(items.map((item, itemIndex) => ({
                ...item,
                amount: formatAmount(candidateAmounts[itemIndex]),
                probability: formatProbability(probabilities[itemIndex])
              }))),
              preservedAverage: true,
              adjustedAmounts: true
            };
          } catch (error) {
            // Continue searching by the smallest amount adjustment.
          }
        }
      }

      if (averageCents >= 1 && averageCents < 9999999) {
        return {
          items: [
            { ...items[lowIndex], amount: formatAmount(averageCents - 1), probability: "50.0000" },
            { ...items[highIndex], amount: formatAmount(averageCents + 1), probability: "50.0000" }
          ],
          preservedAverage: true,
          adjustedAmounts: true
        };
      }
    }

    if (averageCents != null) {
      let minCents = parseAmountCents(config.minAmount);
      let maxCents = parseAmountCents(config.maxAmount);
      if (minCents == null) minCents = Math.min(...amounts.filter(amount => amount != null));
      if (maxCents == null) maxCents = Math.max(...amounts.filter(amount => amount != null));
      if (minCents >= averageCents) minCents = Math.max(0, averageCents - 1);
      if (maxCents <= averageCents) maxCents = averageCents + 1;

      for (let seed = 0; seed < 15; seed += 1) {
        try {
          const generated = generate({
            minAmount: formatAmount(minCents),
            maxAmount: formatAmount(maxCents),
            averageAmount: formatAmount(averageCents),
            count: items.length,
            seed: Number(config.seed || 0) + seed
          });
          return {
            items: generated.items.map((item, index) => ({ ...item, id: items[index] && items[index].id })),
            preservedAverage: true,
            adjustedAmounts: true
          };
        } catch (error) {
          // Try another generated amount profile.
        }
      }
    }

    throw new Error("删除后无法形成精确方案，请调整补贴目标");
  }

  function recalculate(items) {
    const parsed = items.map(item => ({
      amount: parseAmountCents(item.amount),
      probability: parseProbabilityUnits(item.probability)
    }));

    const validAmounts = parsed.map(item => item.amount).filter(amount => amount != null);
    const minCents = validAmounts.length ? Math.min(...validAmounts) : null;
    const maxCents = validAmounts.length ? Math.max(...validAmounts) : null;
    const probabilityTotalUnits = parsed.reduce((sum, item) => sum + (item.probability == null ? 0 : item.probability), 0);
    const weighted = parsed.reduce((sum, item) => {
      if (item.amount == null || item.probability == null) return sum;
      return sum + item.amount * item.probability;
    }, 0);
    const averageCents = probabilityTotalUnits > 0 ? Math.round(weighted / PROB_TOTAL_UNITS) : 0;
    const weightedAverageExact = probabilityTotalUnits === PROB_TOTAL_UNITS && weighted === averageCents * PROB_TOTAL_UNITS;

    return {
      minAmount: minCents == null ? "" : formatAmount(minCents),
      maxAmount: maxCents == null ? "" : formatAmount(maxCents),
      averageAmount: formatAmount(averageCents),
      probabilityTotal: formatProbability(probabilityTotalUnits),
      probabilityTotalUnits,
      probabilityTotalValid: probabilityTotalUnits === PROB_TOTAL_UNITS,
      weightedAverageExact,
      amountValid: parsed.every(item => item.amount != null),
      probabilityValid: parsed.every(item => item.probability != null),
      hasMinAndMax: minCents != null && maxCents != null
    };
  }

  const api = {
    PROB_TOTAL_UNITS,
    parseAmountCents,
    parseProbabilityUnits,
    formatAmount,
    formatProbability,
    sortItemsByAmountAsc,
    generate,
    rebalanceProbabilities,
    recalculate
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SubsidyDistributionGenerator = api;
})(typeof window !== "undefined" ? window : globalThis);
