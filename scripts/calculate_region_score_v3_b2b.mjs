#!/usr/bin/env node
/**
 * 区域评分模型 V3 - B端可得指标
 * 
 * 从"电商销量代理"改为"B端可得指标"：
 * 1. 平台覆盖密度（40%）- 该城是否可下单/可配送
 * 2. 可比SKU覆盖率（30%）- 同一规格在多渠道可比的比例
 * 3. 报价稳定性（20%）- 波动率、缺货频率
 * 4. 价差空间（10%）- B端价 vs 到家价的价差
 * 
 * 使用方式：
 * node scripts/calculate_region_score_v3_b2b.mjs
 */

import mysql from 'mysql2/promise';

// 数据库连接
async function getConnection() {
  return await mysql.createConnection(process.env.DATABASE_URL);
}

/**
 * 指标1：平台覆盖密度（40%权重）
 * 
 * 计算逻辑：
 * - B端平台（Tier 1）有数据 = 可下单/可配送
 * - 覆盖密度 = 有数据的B端平台数 / 总B端平台数
 * - 归一化到0-100分
 */
async function calculatePlatformCoverage(conn, cityId) {
  // 获取B端平台总数
  const [b2bChannels] = await conn.query('SELECT COUNT(*) as total FROM channels WHERE tier = 1');
  const totalB2BChannels = b2bChannels[0].total;
  
  // 获取该城市有数据的B端平台数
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
 * 指标2：可比SKU覆盖率（30%权重）
 * 
 * 计算逻辑：
 * - 可比SKU = 同一规格在多个B端渠道都有数据，且dqStatus='可比'
 * - 覆盖率 = 可比SKU数 / 总SKU数
 * - 归一化到0-100分
 */
async function calculateComparableSKUCoverage(conn, cityId) {
  // 获取总SKU数
  const [totalSkus] = await conn.query('SELECT COUNT(*) as total FROM skus');
  const totalSKUCount = totalSkus[0].total;
  
  // 获取该城市在多个B端渠道都有可比数据的SKU数
  const [comparableSkus] = await conn.query(`
    SELECT COUNT(DISTINCT pr.skuId) as comparable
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
 * 指标3：报价稳定性（20%权重）
 * 
 * 计算逻辑：
 * - 波动率 = 标准差 / 平均价格
 * - 缺货频率 = 缺货记录数 / 总记录数
 * - 稳定性得分 = (1 - 波动率) * 0.7 + (1 - 缺货频率) * 0.3
 * - 归一化到0-100分
 */
async function calculatePriceStability(conn, cityId) {
  // 计算价格波动率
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
  
  // 计算缺货频率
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
  
  // 稳定性得分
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
 * 指标4：价差空间（10%权重）
 * 
 * 计算逻辑：
 * - B端价 = Tier 1渠道的平均价格
 * - 到家价 = Tier 2渠道的平均价格
 * - 价差率 = (到家价 - B端价) / 到家价
 * - 价差空间得分 = 价差率（正值越大越好，表示B端价格优势明显）
 * - 归一化到0-100分
 */
async function calculatePriceGap(conn, cityId) {
  // B端平均价格（Tier 1）
  const [b2bPrice] = await conn.query(`
    SELECT AVG(pricePerKg) as avgPrice
    FROM priceRecords pr
    JOIN channels ch ON pr.channelId = ch.id
    WHERE pr.cityId = ? AND ch.tier = 1 AND pr.dqStatus = '可比'
  `, [cityId]);
  
  const b2bAvgPrice = parseFloat(b2bPrice[0].avgPrice) || 0;
  
  // 到家价平均价格（Tier 2）
  const [retailPrice] = await conn.query(`
    SELECT AVG(pricePerKg) as avgPrice
    FROM priceRecords pr
    JOIN channels ch ON pr.channelId = ch.id
    WHERE pr.cityId = ? AND ch.tier = 2 AND pr.dqStatus = '可比'
  `, [cityId]);
  
  const retailAvgPrice = parseFloat(retailPrice[0].avgPrice) || 0;
  
  // 计算价差率
  const priceGapRate = retailAvgPrice > 0 
    ? (retailAvgPrice - b2bAvgPrice) / retailAvgPrice 
    : 0;
  
  // 归一化到0-100分（假设20%价差为满分）
  const score = Math.max(0, Math.min(100, priceGapRate / 0.2 * 100));
  
  return {
    score,
    b2bAvgPrice: b2bAvgPrice.toFixed(2),
    retailAvgPrice: retailAvgPrice.toFixed(2),
    priceGapRate: (priceGapRate * 100).toFixed(2) + '%',
    priceGapAmount: (retailAvgPrice - b2bAvgPrice).toFixed(2)
  };
}

/**
 * 计算综合得分
 */
function calculateTotalScore(metrics) {
  const weights = {
    platformCoverage: 0.40,
    comparableSKUCoverage: 0.30,
    priceStability: 0.20,
    priceGap: 0.10
  };
  
  const totalScore = 
    metrics.platformCoverage.score * weights.platformCoverage +
    metrics.comparableSKUCoverage.score * weights.comparableSKUCoverage +
    metrics.priceStability.score * weights.priceStability +
    metrics.priceGap.score * weights.priceGap;
  
  return totalScore.toFixed(2);
}

/**
 * 主函数
 */
async function main() {
  console.log('📊 区域评分模型 V3 - B端可得指标\n');
  
  const conn = await getConnection();
  
  try {
    // 获取所有城市
    const [cities] = await conn.query('SELECT * FROM cities ORDER BY id');
    
    console.log(`评分范围: ${cities.length}个城市\n`);
    console.log('评分维度:');
    console.log('  1. 平台覆盖密度（40%）- 该城是否可下单/可配送');
    console.log('  2. 可比SKU覆盖率（30%）- 同一规格在多渠道可比的比例');
    console.log('  3. 报价稳定性（20%）- 波动率、缺货频率');
    console.log('  4. 价差空间（10%）- B端价 vs 到家价的价差\n');
    console.log('='.repeat(80) + '\n');
    
    const results = [];
    
    for (const city of cities) {
      console.log(`📍 ${city.name}`);
      
      // 计算各项指标
      const platformCoverage = await calculatePlatformCoverage(conn, city.id);
      const comparableSKUCoverage = await calculateComparableSKUCoverage(conn, city.id);
      const priceStability = await calculatePriceStability(conn, city.id);
      const priceGap = await calculatePriceGap(conn, city.id);
      
      const metrics = {
        platformCoverage,
        comparableSKUCoverage,
        priceStability,
        priceGap
      };
      
      // 计算综合得分
      const totalScore = calculateTotalScore(metrics);
      
      // 输出结果
      console.log(`  综合得分: ${totalScore}分`);
      console.log(`  ├─ 平台覆盖密度: ${platformCoverage.score.toFixed(2)}分 (${platformCoverage.covered}/${platformCoverage.total}平台, ${platformCoverage.coverageRate})`);
      console.log(`  ├─ 可比SKU覆盖率: ${comparableSKUCoverage.score.toFixed(2)}分 (${comparableSKUCoverage.comparable}/${comparableSKUCoverage.total}SKU, ${comparableSKUCoverage.coverageRate})`);
      console.log(`  ├─ 报价稳定性: ${priceStability.score.toFixed(2)}分 (波动率${priceStability.volatility}, 缺货率${priceStability.outOfStockRate})`);
      console.log(`  └─ 价差空间: ${priceGap.score.toFixed(2)}分 (B端${priceGap.b2bAvgPrice}元/kg, 到家${priceGap.retailAvgPrice}元/kg, 价差${priceGap.priceGapRate})\n`);
      
      results.push({
        cityId: city.id,
        cityName: city.name,
        totalScore: parseFloat(totalScore),
        metrics
      });
    }
    
    // 按得分排序
    results.sort((a, b) => b.totalScore - a.totalScore);
    
    // 输出排名
    console.log('='.repeat(80));
    console.log('\n🏆 城市排名（按综合得分）:\n');
    results.forEach((r, i) => {
      console.log(`  ${i + 1}. ${r.cityName}: ${r.totalScore}分`);
    });
    
    // 更新数据库
    console.log('\n💾 更新数据库...');
    for (const result of results) {
      await conn.query(
        'UPDATE cities SET priority = ? WHERE id = ?',
        [result.totalScore, result.cityId]
      );
    }
    
    console.log('✅ 区域评分完成！');
    
  } finally {
    await conn.end();
  }
}

main().catch(console.error);
