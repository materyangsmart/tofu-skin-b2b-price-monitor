/**
 * 区域优先级评分模型
 * 
 * 目标：为江浙沪9个样板城市提供量化的市场拓展优先级建议
 * 
 * 评分维度：
 * 1. 销量得分（40%）- 基于销量代理指标
 * 2. 竞争热度得分（30%）- 基于渠道覆盖率和商品数量
 * 3. 价格水平得分（20%）- 基于平均价格与全局价格的比较
 * 4. 价格稳定性得分（10%）- 基于价格波动系数
 * 
 * 输出：城市评分表（JSON + 数据库）
 * 
 * 使用方式：
 * node calculate_region_score.mjs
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
  sales: 0.40,        // 销量得分权重
  competition: 0.30,  // 竞争热度得分权重
  priceLevel: 0.20,   // 价格水平得分权重
  priceStability: 0.10 // 价格稳定性得分权重
};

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
 * 归一化函数（将数值映射到0-100分）
 * @param {number} value - 原始值
 * @param {number} min - 最小值
 * @param {number} max - 最大值
 * @param {boolean} reverse - 是否反向（值越小分数越高）
 */
function normalize(value, min, max, reverse = false) {
  if (max === min) return 50; // 避免除零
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
 * 获取城市基础数据
 */
async function getCityData(conn) {
  const sql = `
    SELECT 
      c.id as cityId,
      c.name as cityName,
      c.province,
      COUNT(DISTINCT pr.id) as totalRecords,
      COUNT(DISTINCT pr.channelId) as channelCount,
      COUNT(DISTINCT pr.skuId) as skuCount,
      SUM(pr.salesProxy) as totalSalesProxy,
      AVG(pr.pricePerKg) as avgPrice,
      MIN(pr.pricePerKg) as minPrice,
      MAX(pr.pricePerKg) as maxPrice
    FROM cities c
    LEFT JOIN priceRecords pr ON c.id = pr.cityId AND pr.dqStatus = '可比'
    GROUP BY c.id, c.name, c.province
    ORDER BY c.id
  `;
  
  const [rows] = await conn.execute(sql);
  return rows;
}

/**
 * 获取城市的价格波动数据（用于计算价格稳定性）
 */
async function getCityPriceVolatility(conn, cityId) {
  const sql = `
    SELECT pricePerKg
    FROM priceRecords
    WHERE cityId = ? AND dqStatus = '可比' AND pricePerKg IS NOT NULL
  `;
  
  const [rows] = await conn.execute(sql, [cityId]);
  const prices = rows.map(r => parseFloat(r.pricePerKg));
  
  if (prices.length === 0) return 0;
  
  const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
  const stdDev = calculateStdDev(prices);
  
  // 变异系数（CV）= 标准差 / 平均值
  return stdDev / avg;
}

/**
 * 计算销量得分（40%权重）
 * 基于销量代理指标总和
 */
function calculateSalesScore(cityData, allCities) {
  const salesValues = allCities.map(c => c.totalSalesProxy || 0);
  const min = Math.min(...salesValues);
  const max = Math.max(...salesValues);
  
  return normalize(cityData.totalSalesProxy || 0, min, max);
}

/**
 * 计算竞争热度得分（30%权重）
 * 基于渠道覆盖率和商品数量
 * 竞争热度越高，说明市场越活跃，优先级越高
 */
function calculateCompetitionScore(cityData, allCities) {
  // 渠道覆盖率得分（50%）
  const channelCounts = allCities.map(c => c.channelCount || 0);
  const channelMin = Math.min(...channelCounts);
  const channelMax = Math.max(...channelCounts);
  const channelScore = normalize(cityData.channelCount || 0, channelMin, channelMax);
  
  // 商品数量得分（50%）
  const skuCounts = allCities.map(c => c.skuCount || 0);
  const skuMin = Math.min(...skuCounts);
  const skuMax = Math.max(...skuCounts);
  const skuScore = normalize(cityData.skuCount || 0, skuMin, skuMax);
  
  return channelScore * 0.5 + skuScore * 0.5;
}

/**
 * 计算价格水平得分（20%权重）
 * 价格越高，说明市场接受度越好，优先级越高
 */
function calculatePriceLevelScore(cityData, allCities) {
  const avgPrices = allCities.map(c => c.avgPrice || 0).filter(p => p > 0);
  if (avgPrices.length === 0) return 50;
  
  const min = Math.min(...avgPrices);
  const max = Math.max(...avgPrices);
  
  return normalize(cityData.avgPrice || 0, min, max);
}

/**
 * 计算价格稳定性得分（10%权重）
 * 价格越稳定（变异系数越小），说明市场越成熟，优先级越高
 */
function calculatePriceStabilityScore(volatility, allVolatilities) {
  const min = Math.min(...allVolatilities);
  const max = Math.max(...allVolatilities);
  
  // 反向归一化：变异系数越小，分数越高
  return normalize(volatility, min, max, true);
}

/**
 * 计算综合得分
 */
function calculateTotalScore(scores) {
  return (
    scores.salesScore * WEIGHTS.sales +
    scores.competitionScore * WEIGHTS.competition +
    scores.priceLevelScore * WEIGHTS.priceLevel +
    scores.priceStabilityScore * WEIGHTS.priceStability
  );
}

/**
 * 确定优先级等级
 */
function determinePriority(totalScore) {
  if (totalScore >= 80) return 'P0';
  if (totalScore >= 60) return 'P1';
  if (totalScore >= 40) return 'P2';
  return 'P3';
}

/**
 * 生成推荐理由
 */
function generateRecommendation(cityData, scores, totalScore) {
  const reasons = [];
  
  // 销量分析
  if (scores.salesScore >= 70) {
    reasons.push(`销量代理指标高（${cityData.totalSalesProxy}），市场需求旺盛`);
  } else if (scores.salesScore < 30) {
    reasons.push(`销量代理指标较低（${cityData.totalSalesProxy}），需谨慎评估市场容量`);
  }
  
  // 竞争热度分析
  if (scores.competitionScore >= 70) {
    reasons.push(`渠道覆盖广（${cityData.channelCount}个渠道），市场竞争活跃`);
  } else if (scores.competitionScore < 30) {
    reasons.push(`渠道覆盖少（${cityData.channelCount}个渠道），市场尚未充分开发`);
  }
  
  // 价格水平分析
  if (cityData.avgPrice && scores.priceLevelScore >= 70) {
    reasons.push(`平均价格较高（${parseFloat(cityData.avgPrice).toFixed(2)}元/kg），市场接受度好`);
  } else if (cityData.avgPrice && scores.priceLevelScore < 30) {
    reasons.push(`平均价格较低（${parseFloat(cityData.avgPrice).toFixed(2)}元/kg），价格竞争激烈`);
  }
  
  // 价格稳定性分析
  if (scores.priceStabilityScore >= 70) {
    reasons.push(`价格波动小，市场成熟稳定`);
  } else if (scores.priceStabilityScore < 30) {
    reasons.push(`价格波动大，市场尚不稳定`);
  }
  
  // 综合建议
  let recommendation = '';
  if (totalScore >= 80) {
    recommendation = '强烈推荐优先进入，市场条件优越';
  } else if (totalScore >= 60) {
    recommendation = '推荐进入，市场潜力较大';
  } else if (totalScore >= 40) {
    recommendation = '可考虑进入，需进一步调研';
  } else {
    recommendation = '暂不推荐，市场条件不成熟';
  }
  
  return {
    recommendation,
    reasons: reasons.join('；')
  };
}

/**
 * 保存评分结果到数据库
 */
async function saveToDatabase(conn, scores) {
  // 清空旧数据
  await conn.execute('DELETE FROM regionScores');
  
  // 插入新数据
  const sql = `
    INSERT INTO regionScores (
      cityId, totalScore, salesScore, competitionScore,
      priceScore, recommendation
    ) VALUES (?, ?, ?, ?, ?, ?)
  `;
  
  for (const score of scores) {
    const combinedRecommendation = `${score.priority} - ${score.recommendation}\n${score.reasons}`;
    await conn.execute(sql, [
      score.cityId,
      score.totalScore,
      score.salesScore,
      score.competitionScore,
      score.priceLevelScore,
      combinedRecommendation
    ]);
  }
}

/**
 * 主函数
 */
async function main() {
  console.log('=== 区域优先级评分模型 ===\n');
  console.log('连接数据库...');
  
  const conn = await createConnection();
  console.log('✓ 数据库连接成功\n');
  
  try {
    // 1. 获取城市基础数据
    console.log('📊 获取城市基础数据...');
    const cityData = await getCityData(conn);
    console.log(`   ✓ 获取到 ${cityData.length} 个城市的数据\n`);
    
    // 2. 计算每个城市的价格波动率
    console.log('📈 计算价格波动率...');
    const volatilities = [];
    for (const city of cityData) {
      const volatility = await getCityPriceVolatility(conn, city.cityId);
      volatilities.push(volatility);
    }
    console.log('   ✓ 价格波动率计算完成\n');
    
    // 3. 计算各维度得分
    console.log('🎯 计算各维度得分...');
    const results = [];
    
    for (let i = 0; i < cityData.length; i++) {
      const city = cityData[i];
      const volatility = volatilities[i];
      
      // 计算各维度得分
      const salesScore = calculateSalesScore(city, cityData);
      const competitionScore = calculateCompetitionScore(city, cityData);
      const priceLevelScore = calculatePriceLevelScore(city, cityData);
      const priceStabilityScore = calculatePriceStabilityScore(volatility, volatilities);
      
      // 计算综合得分
      const scores = {
        salesScore,
        competitionScore,
        priceLevelScore,
        priceStabilityScore
      };
      const totalScore = calculateTotalScore(scores);
      
      // 确定优先级
      const priority = determinePriority(totalScore);
      
      // 生成推荐
      const { recommendation, reasons } = generateRecommendation(city, scores, totalScore);
      
      results.push({
        cityId: city.cityId,
        cityName: city.cityName,
        province: city.province,
        totalScore: parseFloat(totalScore.toFixed(2)),
        salesScore: parseFloat(salesScore.toFixed(2)),
        competitionScore: parseFloat(competitionScore.toFixed(2)),
        priceLevelScore: parseFloat(priceLevelScore.toFixed(2)),
        priceStabilityScore: parseFloat(priceStabilityScore.toFixed(2)),
        priority,
        recommendation,
        reasons,
        // 原始数据（用于参考）
        rawData: {
          totalSalesProxy: city.totalSalesProxy,
          channelCount: city.channelCount,
          skuCount: city.skuCount,
          avgPrice: city.avgPrice ? parseFloat(parseFloat(city.avgPrice).toFixed(2)) : null,
          priceVolatility: parseFloat(volatility.toFixed(4))
        }
      });
    }
    
    // 按总分排序
    results.sort((a, b) => b.totalScore - a.totalScore);
    
    console.log('   ✓ 评分计算完成\n');
    
    // 4. 输出结果
    console.log('📋 评分结果：\n');
    console.log('排名 | 城市   | 总分  | 优先级 | 推荐理由');
    console.log('-----|--------|-------|--------|----------');
    results.forEach((r, index) => {
      console.log(`${(index + 1).toString().padStart(4)} | ${r.cityName.padEnd(6)} | ${r.totalScore.toFixed(1).padStart(5)} | ${r.priority.padEnd(6)} | ${r.recommendation}`);
    });
    
    // 5. 保存到JSON文件
    const filepath = path.join(OUTPUT_DIR, 'region_scores.json');
    fs.writeFileSync(filepath, JSON.stringify(results, null, 2), 'utf-8');
    console.log(`\n💾 已保存到: ${filepath}`);
    
    // 6. 保存到数据库
    console.log('\n💾 保存到数据库...');
    await saveToDatabase(conn, results);
    console.log('   ✓ 数据库保存成功');
    
    console.log('\n=== 评分完成 ===');
    
  } finally {
    await conn.end();
    console.log('\n✓ 数据库连接已关闭');
  }
}

main().catch(error => {
  console.error('\n✗ 评分失败:', error);
  process.exit(1);
});
