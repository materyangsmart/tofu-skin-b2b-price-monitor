/**
 * 区域优先级评分模型 v2
 * 
 * 改进：
 * 1. 无数据城市：评分=NA，优先级="缺数据待采集"
 * 2. 低样本量警告（<20条）
 * 3. 记录sample_size、coverage_days、channel_count
 * 
 * 使用方式：
 * node calculate_region_score_v2.mjs
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 数据库连接配置
const DB_CONFIG = {
  uri: process.env.DATABASE_URL
};

// 输出目录
const OUTPUT_DIR = path.join(__dirname, '../data/aggregated');
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

// 评分权重
const WEIGHTS = {
  sales: 0.40,
  competition: 0.30,
  priceLevel: 0.20,
  priceStability: 0.10
};

// 最小样本量阈值
const MIN_SAMPLE_SIZE = 20;

/**
 * 解析MySQL连接字符串
 */
function parseMySQLUri(uri) {
  const match = uri.match(/mysql:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/([^?]+)(\?.*)?/);
  if (!match) throw new Error('Invalid MySQL URI');
  
  return {
    host: match[3],
    port: parseInt(match[4]),
    user: match[1],
    password: match[2],
    database: match[5],
    ssl: { rejectUnauthorized: true }
  };
}

/**
 * 创建数据库连接
 */
async function createConnection() {
  const config = parseMySQLUri(DB_CONFIG.uri);
  return await mysql.createConnection(config);
}

/**
 * 归一化函数
 */
function normalize(value, min, max, reverse = false) {
  if (max === min) return 50;
  const normalized = ((value - min) / (max - min)) * 100;
  return reverse ? 100 - normalized : normalized;
}

/**
 * 计算标准差
 */
function calculateStdDev(values) {
  if (values.length === 0) return 0;
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, val) => sum + Math.pow(val - avg, 2), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * 获取城市数据（包含样本量和覆盖天数）
 */
async function getCityDataWithMetrics(conn) {
  const sql = `
    SELECT 
      c.id as cityId,
      c.name as cityName,
      COUNT(DISTINCT pr.id) as sampleSize,
      COUNT(DISTINCT pr.channelId) as channelCount,
      COUNT(DISTINCT DATE(pr.collectedAt)) as coverageDays,
      SUM(pr.salesProxy) as totalSalesProxy,
      AVG(pr.pricePerKg) as avgPrice,
      COUNT(DISTINCT pr.skuId) as skuCount
    FROM cities c
    LEFT JOIN priceRecords pr ON c.id = pr.cityId AND pr.dqStatus = '可比'
    GROUP BY c.id, c.name
  `;
  
  const [rows] = await conn.query(sql);
  return rows;
}

/**
 * 计算价格波动率
 */
async function calculatePriceVolatility(conn, cityId) {
  const sql = `
    SELECT pricePerKg
    FROM priceRecords
    WHERE cityId = ? AND dqStatus = '可比'
  `;
  
  const [rows] = await conn.query(sql, [cityId]);
  
  if (rows.length === 0) return null;
  
  const prices = rows.map(r => parseFloat(r.pricePerKg));
  const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
  const stdDev = calculateStdDev(prices);
  
  // 变异系数 (Coefficient of Variation)
  return avg > 0 ? stdDev / avg : 0;
}

/**
 * 计算城市评分（处理缺数据情况）
 */
async function calculateCityScores(conn) {
  console.log('📊 获取城市数据（含样本量和覆盖天数）...\n');
  
  const cityData = await getCityDataWithMetrics(conn);
  
  console.log(`   ✓ 获取到 ${cityData.length} 个城市的数据\n`);
  
  // 分离有数据和无数据的城市
  const citiesWithData = cityData.filter(c => c.sampleSize > 0);
  const citiesWithoutData = cityData.filter(c => c.sampleSize === 0);
  
  console.log(`   有数据城市: ${citiesWithData.length}`);
  console.log(`   无数据城市: ${citiesWithoutData.length}\n`);
  
  // 计算价格波动率
  console.log('📈 计算价格波动率...\n');
  for (const city of citiesWithData) {
    city.priceCV = await calculatePriceVolatility(conn, city.cityId);
  }
  console.log('   ✓ 价格波动率计算完成\n');
  
  // 对有数据的城市进行评分
  const scores = [];
  
  if (citiesWithData.length > 0) {
    // 计算全局统计值
    const maxSalesProxy = Math.max(...citiesWithData.map(c => c.totalSalesProxy || 0));
    const minSalesProxy = Math.min(...citiesWithData.map(c => c.totalSalesProxy || 0));
    
    const maxChannelCount = Math.max(...citiesWithData.map(c => c.channelCount));
    const minChannelCount = Math.min(...citiesWithData.map(c => c.channelCount));
    
    const maxSkuCount = Math.max(...citiesWithData.map(c => c.skuCount));
    const minSkuCount = Math.min(...citiesWithData.map(c => c.skuCount));
    
    const maxAvgPrice = Math.max(...citiesWithData.map(c => c.avgPrice || 0));
    const minAvgPrice = Math.min(...citiesWithData.map(c => c.avgPrice || 0));
    
    const maxPriceCV = Math.max(...citiesWithData.map(c => c.priceCV || 0));
    const minPriceCV = Math.min(...citiesWithData.map(c => c.priceCV || 0));
    
    console.log('🎯 计算各维度得分...\n');
    
    for (const city of citiesWithData) {
      // 1. 销量得分
      const salesScore = normalize(city.totalSalesProxy || 0, minSalesProxy, maxSalesProxy);
      
      // 2. 竞争热度得分（渠道覆盖 + SKU数量）
      const channelScore = normalize(city.channelCount, minChannelCount, maxChannelCount);
      const skuScore = normalize(city.skuCount, minSkuCount, maxSkuCount);
      const competitionScore = (channelScore + skuScore) / 2;
      
      // 3. 价格水平得分（价格越高说明市场接受度越好）
      const priceLevelScore = normalize(city.avgPrice || 0, minAvgPrice, maxAvgPrice);
      
      // 4. 价格稳定性得分（CV越小越稳定）
      const priceStabilityScore = normalize(city.priceCV || 0, minPriceCV, maxPriceCV, true);
      
      // 综合得分
      const totalScore = 
        salesScore * WEIGHTS.sales +
        competitionScore * WEIGHTS.competition +
        priceLevelScore * WEIGHTS.priceLevel +
        priceStabilityScore * WEIGHTS.priceStability;
      
      // 判断优先级
      let priority, recommendation;
      let warning = null;
      
      // 低样本量警告
      if (city.sampleSize < MIN_SAMPLE_SIZE) {
        warning = `样本量不足（${city.sampleSize}条 < ${MIN_SAMPLE_SIZE}条），评分可信度较低`;
      }
      
      if (totalScore >= 60) {
        priority = 'P1';
        recommendation = '推荐进入，市场潜力较大';
      } else if (totalScore >= 40) {
        priority = 'P2';
        recommendation = '可考虑进入，需进一步调研';
      } else {
        priority = 'P3';
        recommendation = '暂不推荐，市场条件不成熟';
      }
      
      scores.push({
        cityId: city.cityId,
        cityName: city.cityName,
        totalScore: parseFloat(totalScore.toFixed(1)),
        salesScore: parseFloat(salesScore.toFixed(1)),
        competitionScore: parseFloat(competitionScore.toFixed(1)),
        priceLevelScore: parseFloat(priceLevelScore.toFixed(1)),
        priceStabilityScore: parseFloat(priceStabilityScore.toFixed(1)),
        priority,
        recommendation,
        warning,
        // 元数据
        sampleSize: city.sampleSize,
        channelCount: city.channelCount,
        coverageDays: city.coverageDays,
        avgPrice: city.avgPrice ? parseFloat(parseFloat(city.avgPrice).toFixed(2)) : null,
        priceCV: city.priceCV ? parseFloat(city.priceCV.toFixed(4)) : null
      });
    }
  }
  
  // 处理无数据城市
  for (const city of citiesWithoutData) {
    scores.push({
      cityId: city.cityId,
      cityName: city.cityName,
      totalScore: null,
      salesScore: null,
      competitionScore: null,
      priceLevelScore: null,
      priceStabilityScore: null,
      priority: '缺数据待采集',
      recommendation: '暂无数据，无法评估',
      warning: '该城市尚无采集数据',
      sampleSize: 0,
      channelCount: 0,
      coverageDays: 0,
      avgPrice: null,
      priceCV: null
    });
  }
  
  // 按总分排序（无数据的排在最后）
  scores.sort((a, b) => {
    if (a.totalScore === null) return 1;
    if (b.totalScore === null) return -1;
    return b.totalScore - a.totalScore;
  });
  
  console.log('   ✓ 评分计算完成\n');
  
  return scores;
}

/**
 * 保存到数据库
 */
async function saveToDatabase(conn, scores) {
  console.log('💾 保存到数据库...\n');
  
  // 清空旧数据
  await conn.query('DELETE FROM regionScores');
  
  // 插入新数据
  for (const score of scores) {
    await conn.query(`
      INSERT INTO regionScores (
        cityId, totalScore, salesScore, competitionScore,
        priceLevelScore, priceStabilityScore, priority,
        recommendation, warning, sampleSize, channelCount,
        coverageDays, avgPrice, priceCV
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      score.cityId,
      score.totalScore,
      score.salesScore,
      score.competitionScore,
      score.priceLevelScore,
      score.priceStabilityScore,
      score.priority,
      score.recommendation,
      score.warning,
      score.sampleSize,
      score.channelCount,
      score.coverageDays,
      score.avgPrice,
      score.priceCV
    ]);
  }
  
  console.log('   ✓ 数据库保存成功\n');
}

/**
 * 打印评分结果
 */
function printScores(scores) {
  console.log('📋 评分结果：\n');
  console.log('排名 | 城市   | 总分  | 优先级 | 样本量 | 推荐理由');
  console.log('-----|--------|-------|--------|--------|----------');
  
  scores.forEach((score, index) => {
    const rank = index + 1;
    const totalScoreStr = score.totalScore !== null ? score.totalScore.toFixed(1).padStart(5) : '  N/A';
    const sampleSizeStr = score.sampleSize.toString().padStart(4);
    const warningMark = score.warning ? ' ⚠️' : '';
    
    console.log(
      `${rank.toString().padStart(4)} | ${score.cityName.padEnd(8)} | ${totalScoreStr} | ${score.priority.padEnd(6)} | ${sampleSizeStr} | ${score.recommendation}${warningMark}`
    );
    
    if (score.warning) {
      console.log(`     └─ ${score.warning}`);
    }
  });
  
  console.log();
}

/**
 * 主函数
 */
async function main() {
  console.log('=== 区域优先级评分模型 v2 ===\n');
  
  console.log('连接数据库...');
  const conn = await createConnection();
  console.log('✓ 数据库连接成功\n');
  
  try {
    // 计算评分
    const scores = await calculateCityScores(conn);
    
    // 打印结果
    printScores(scores);
    
    // 保存到文件
    const outputPath = path.join(OUTPUT_DIR, 'region_scores_v2.json');
    fs.writeFileSync(outputPath, JSON.stringify(scores, null, 2), 'utf-8');
    console.log(`💾 已保存到: ${outputPath}\n`);
    
    // 保存到数据库
    await saveToDatabase(conn, scores);
    
    console.log('=== 评分完成 ===\n');
    
    // 统计摘要
    const withData = scores.filter(s => s.totalScore !== null);
    const withoutData = scores.filter(s => s.totalScore === null);
    const lowSample = withData.filter(s => s.warning);
    
    console.log('📊 统计摘要:');
    console.log(`   有数据城市: ${withData.length}`);
    console.log(`   无数据城市: ${withoutData.length}`);
    console.log(`   低样本量警告: ${lowSample.length}`);
    
  } finally {
    await conn.end();
    console.log('\n✓ 数据库连接已关闭');
  }
}

main().catch(error => {
  console.error('\n✗ 评分失败:', error);
  process.exit(1);
});
