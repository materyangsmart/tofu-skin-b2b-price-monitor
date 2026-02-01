#!/usr/bin/env node
/**
 * 区域评分模型 V3 Final - 缺失处理与两套评分
 * 
 * Score_v1（B端进入优先级）：
 * - 只基于Tier 1的3个指标
 * - 平台覆盖密度（44.44%）
 * - 可比SKU覆盖率（33.33%）
 * - 报价稳定性（22.22%）
 * 
 * Score_v2（综合利润空间机会）：
 * - 包含价差空间指标
 * - 需满足数据门槛：≥168条可比记录 + Tier2可比率≥70%
 * - 平台覆盖密度（40%）
 * - 可比SKU覆盖率（30%）
 * - 报价稳定性（20%）
 * - 价差空间（10%）
 * 
 * 使用方式：
 * node scripts/calculate_region_score_v3_final.mjs
 */

import mysql from 'mysql2/promise';

// 配置：启用价差空间的数据门槛
const TIER2_DATA_THRESHOLD = {
  minComparableRecords: 168, // 12SKU × 2次/天 × 7天
  minComparableRate: 0.70    // 70%可比率
};

// 数据库连接
async function getConnection() {
  return await mysql.createConnection(process.env.DATABASE_URL);
}

/**
 * 检查Tier2数据覆盖情况
 */
async function checkTier2Coverage(conn, cityId) {
  // 获取Tier2数据总数
  const [totalRecords] = await conn.query(`
    SELECT COUNT(*) as total
    FROM priceRecords pr
    JOIN channels ch ON pr.channelId = ch.id
    WHERE pr.cityId = ? AND ch.tier = 2
  `, [cityId]);
  
  const total = totalRecords[0].total;
  
  // 获取Tier2可比数据数
  const [comparableRecords] = await conn.query(`
    SELECT COUNT(*) as comparable
    FROM priceRecords pr
    JOIN channels ch ON pr.channelId = ch.id
    WHERE pr.cityId = ? AND ch.tier = 2 AND pr.dqStatus = '可比'
  `, [cityId]);
  
  const comparable = comparableRecords[0].comparable;
  const comparableRate = total > 0 ? comparable / total : 0;
  
  // 判断是否满足门槛
  const meetsThreshold = 
    comparable >= TIER2_DATA_THRESHOLD.minComparableRecords &&
    comparableRate >= TIER2_DATA_THRESHOLD.minComparableRate;
  
  return {
    tier2_missing: total === 0,
    tier2_sample_size: total,
    tier2_comparable: comparable,
    tier2_comparable_rate: comparableRate,
    meets_threshold: meetsThreshold,
    score_confidence: meetsThreshold ? 'HIGH' : (total > 0 ? 'MEDIUM' : 'LOW')
  };
}

/**
 * 指标1：平台覆盖密度
 */
async function calculatePlatformCoverage(conn, cityId) {
  const [b2bChannels] = await conn.query('SELECT COUNT(*) as total FROM channels WHERE tier = 1');
  const totalB2BChannels = b2bChannels[0].total;
  
  const [coveredChannels] = await conn.query(`
    SELECT COUNT(DISTINCT channelId) as covered
    FROM priceRecords pr
    JOIN channels ch ON pr.channelId = ch.id
    WHERE pr.cityId = ? AND ch.tier = 1
  `, [cityId]);
  
  const covered = coveredChannels[0].covered;
  const coverageRate = covered / totalB2BChannels;
  const score = coverageRate * 100;
  
  return {
    score,
    covered,
    total: totalB2BChannels,
    coverageRate: (coverageRate * 100).toFixed(2) + '%'
  };
}

/**
 * 指标2：可比SKU覆盖率
 */
async function calculateComparableSKUCoverage(conn, cityId) {
  const [totalSkus] = await conn.query('SELECT COUNT(*) as total FROM skus');
  const totalSKUCount = totalSkus[0].total;
  
  const [comparableSkus] = await conn.query(`
    SELECT skuId, COUNT(DISTINCT channelId) as channelCount
    FROM priceRecords pr
    JOIN channels ch ON pr.channelId = ch.id
    WHERE pr.cityId = ? 
      AND ch.tier = 1 
      AND pr.dqStatus = '可比'
    GROUP BY pr.skuId
    HAVING COUNT(DISTINCT pr.channelId) >= 2
  `, [cityId]);
  
  const comparableCount = comparableSkus.length;
  const coverageRate = comparableCount / totalSKUCount;
  const score = coverageRate * 100;
  
  return {
    score,
    comparable: comparableCount,
    total: totalSKUCount,
    coverageRate: (coverageRate * 100).toFixed(2) + '%'
  };
}

/**
 * 指标3：报价稳定性
 */
async function calculatePriceStability(conn, cityId) {
  const [priceStats] = await conn.query(`
    SELECT 
      AVG(pricePerKg) as avgPrice,
      STDDEV(pricePerKg) as stdPrice,
      COUNT(*) as total
    FROM priceRecords pr
    JOIN channels ch ON pr.channelId = ch.id
    WHERE pr.cityId = ? AND ch.tier = 1 AND pr.dqStatus = '可比'
  `, [cityId]);
  
  const avgPrice = parseFloat(priceStats[0].avgPrice) || 0;
  const stdPrice = parseFloat(priceStats[0].stdPrice) || 0;
  const volatility = avgPrice > 0 ? stdPrice / avgPrice : 0;
  
  const [stockStats] = await conn.query(`
    SELECT 
      SUM(CASE WHEN stockStatus IN ('无货', '缺货') THEN 1 ELSE 0 END) as outOfStock,
      COUNT(*) as total
    FROM priceRecords pr
    JOIN channels ch ON pr.channelId = ch.id
    WHERE pr.cityId = ? AND ch.tier = 1
  `, [cityId]);
  
  const outOfStockRate = stockStats[0].total > 0 
    ? stockStats[0].outOfStock / stockStats[0].total 
    : 0;
  
  const stabilityScore = (1 - Math.min(volatility, 1)) * 0.7 + (1 - outOfStockRate) * 0.3;
  const score = stabilityScore * 100;
  
  return {
    score,
    volatility: (volatility * 100).toFixed(2) + '%',
    outOfStockRate: (outOfStockRate * 100).toFixed(2) + '%',
    avgPrice: avgPrice.toFixed(2),
    stdPrice: stdPrice.toFixed(2)
  };
}

/**
 * 指标4：价差空间（仅当Tier2数据满足门槛时计算）
 */
async function calculatePriceGap(conn, cityId, tier2Coverage) {
  if (!tier2Coverage.meets_threshold) {
    return {
      score: null, // NA
      available: false,
      reason: tier2Coverage.tier2_missing 
        ? '缺少Tier2数据' 
        : `Tier2数据不足（${tier2Coverage.tier2_comparable}/${TIER2_DATA_THRESHOLD.minComparableRecords}条，可比率${(tier2Coverage.tier2_comparable_rate * 100).toFixed(2)}%）`
    };
  }
  
  const [b2bPrice] = await conn.query(`
    SELECT AVG(pricePerKg) as avgPrice
    FROM priceRecords pr
    JOIN channels ch ON pr.channelId = ch.id
    WHERE pr.cityId = ? AND ch.tier = 1 AND pr.dqStatus = '可比'
  `, [cityId]);
  
  const b2bAvgPrice = parseFloat(b2bPrice[0].avgPrice) || 0;
  
  const [retailPrice] = await conn.query(`
    SELECT AVG(pricePerKg) as avgPrice
    FROM priceRecords pr
    JOIN channels ch ON pr.channelId = ch.id
    WHERE pr.cityId = ? AND ch.tier = 2 AND pr.dqStatus = '可比'
  `, [cityId]);
  
  const retailAvgPrice = parseFloat(retailPrice[0].avgPrice) || 0;
  
  const priceGapRate = retailAvgPrice > 0 
    ? (retailAvgPrice - b2bAvgPrice) / retailAvgPrice 
    : 0;
  
  const score = Math.max(0, Math.min(100, priceGapRate / 0.2 * 100));
  
  return {
    score,
    available: true,
    b2bAvgPrice: b2bAvgPrice.toFixed(2),
    retailAvgPrice: retailAvgPrice.toFixed(2),
    priceGapRate: (priceGapRate * 100).toFixed(2) + '%',
    priceGapAmount: (retailAvgPrice - b2bAvgPrice).toFixed(2)
  };
}

/**
 * 计算Score_v1（B端进入优先级）
 */
function calculateScoreV1(metrics) {
  const weights = {
    platformCoverage: 0.4444,  // 44.44%
    comparableSKUCoverage: 0.3333,  // 33.33%
    priceStability: 0.2222   // 22.22%
  };
  
  const score = 
    metrics.platformCoverage.score * weights.platformCoverage +
    metrics.comparableSKUCoverage.score * weights.comparableSKUCoverage +
    metrics.priceStability.score * weights.priceStability;
  
  return parseFloat(score.toFixed(2));
}

/**
 * 计算Score_v2（综合利润空间机会）
 */
function calculateScoreV2(metrics) {
  if (!metrics.priceGap.available) {
    return null; // 不输出Score_v2
  }
  
  const weights = {
    platformCoverage: 0.40,
    comparableSKUCoverage: 0.30,
    priceStability: 0.20,
    priceGap: 0.10
  };
  
  const score = 
    metrics.platformCoverage.score * weights.platformCoverage +
    metrics.comparableSKUCoverage.score * weights.comparableSKUCoverage +
    metrics.priceStability.score * weights.priceStability +
    metrics.priceGap.score * weights.priceGap;
  
  return parseFloat(score.toFixed(2));
}

/**
 * 主函数
 */
async function main() {
  console.log('📊 区域评分模型 V3 Final - 缺失处理与两套评分\n');
  
  const conn = await getConnection();
  
  try {
    const [cities] = await conn.query('SELECT * FROM cities ORDER BY id');
    
    console.log(`评分范围: ${cities.length}个城市\n`);
    console.log('评分体系:');
    console.log('  Score_v1（B端进入优先级）:');
    console.log('    - 平台覆盖密度（44.44%）');
    console.log('    - 可比SKU覆盖率（33.33%）');
    console.log('    - 报价稳定性（22.22%）');
    console.log('  Score_v2（综合利润空间机会）:');
    console.log('    - 需满足数据门槛：≥168条可比记录 + Tier2可比率≥70%');
    console.log('    - 平台覆盖密度（40%）+ 可比SKU覆盖率（30%）+ 报价稳定性（20%）+ 价差空间（10%）\n');
    console.log('='.repeat(100) + '\n');
    
    const results = [];
    
    for (const city of cities) {
      console.log(`📍 ${city.name}`);
      
      // 检查Tier2数据覆盖
      const tier2Coverage = await checkTier2Coverage(conn, city.id);
      
      // 计算各项指标
      const platformCoverage = await calculatePlatformCoverage(conn, city.id);
      const comparableSKUCoverage = await calculateComparableSKUCoverage(conn, city.id);
      const priceStability = await calculatePriceStability(conn, city.id);
      const priceGap = await calculatePriceGap(conn, city.id, tier2Coverage);
      
      const metrics = {
        platformCoverage,
        comparableSKUCoverage,
        priceStability,
        priceGap,
        tier2Coverage
      };
      
      // 计算两套评分
      const scoreV1 = calculateScoreV1(metrics);
      const scoreV2 = calculateScoreV2(metrics);
      
      // 输出结果
      console.log(`  Score_v1（B端进入优先级）: ${scoreV1}分`);
      console.log(`  ├─ 平台覆盖密度: ${platformCoverage.score.toFixed(2)}分 (${platformCoverage.covered}/${platformCoverage.total}平台)`);
      console.log(`  ├─ 可比SKU覆盖率: ${comparableSKUCoverage.score.toFixed(2)}分 (${comparableSKUCoverage.comparable}/${comparableSKUCoverage.total}SKU)`);
      console.log(`  └─ 报价稳定性: ${priceStability.score.toFixed(2)}分 (波动率${priceStability.volatility})`);
      
      if (scoreV2 !== null) {
        console.log(`  Score_v2（综合利润空间机会）: ${scoreV2}分`);
        console.log(`  └─ 价差空间: ${priceGap.score.toFixed(2)}分 (B端${priceGap.b2bAvgPrice}元/kg, 到家${priceGap.retailAvgPrice}元/kg, 价差${priceGap.priceGapRate})`);
      } else {
        console.log(`  Score_v2（综合利润空间机会）: 暂不计算`);
        console.log(`  └─ 原因: ${priceGap.reason}`);
      }
      
      console.log(`  数据覆盖情况: Tier2样本${tier2Coverage.tier2_sample_size}条, 可比${tier2Coverage.tier2_comparable}条, 置信度${tier2Coverage.score_confidence}\n`);
      
      results.push({
        cityId: city.id,
        cityName: city.name,
        scoreV1,
        scoreV2,
        metrics,
        tier2Coverage
      });
    }
    
    // 按Score_v1排序
    results.sort((a, b) => b.scoreV1 - a.scoreV1);
    
    // 输出排名
    console.log('='.repeat(100));
    console.log('\n🏆 城市排名（按Score_v1 - B端进入优先级）:\n');
    results.forEach((r, i) => {
      const v2Info = r.scoreV2 !== null ? `, Score_v2: ${r.scoreV2}分` : ', Score_v2: 暂不计算';
      console.log(`  ${i + 1}. ${r.cityName}: Score_v1: ${r.scoreV1}分${v2Info} [${r.tier2Coverage.score_confidence}]`);
    });
    
    // 更新数据库（使用Score_v1）
    console.log('\n💾 更新数据库（使用Score_v1）...');
    for (const result of results) {
      await conn.query(
        'UPDATE cities SET priority = ? WHERE id = ?',
        [result.scoreV1, result.cityId]
      );
    }
    
    console.log('✅ 区域评分完成！');
    console.log('\n📌 提示:');
    console.log('  - Score_v1 用于B端攻城顺序决策');
    console.log('  - Score_v2 需等待Tier2数据达到门槛后启用');
    console.log(`  - 门槛要求: ≥${TIER2_DATA_THRESHOLD.minComparableRecords}条可比记录 + 可比率≥${(TIER2_DATA_THRESHOLD.minComparableRate * 100).toFixed(0)}%\n`);
    
  } finally {
    await conn.end();
  }
}

main().catch(console.error);
