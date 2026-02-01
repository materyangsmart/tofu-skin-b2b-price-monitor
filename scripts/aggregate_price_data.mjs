/**
 * 价格数据聚合脚本
 * 
 * 功能：
 * 1. P10/P50/P90价格分位数（按SKU、城市、渠道）
 * 2. 30天价格趋势（每日平均价）
 * 3. 城市对比（同SKU跨城市价格对比）
 * 
 * 输出：JSON文件（可用于前端看板）
 * 
 * 使用方式：
 * node aggregate_price_data.mjs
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
 * 计算分位数
 */
function calculatePercentile(sortedArray, percentile) {
  if (sortedArray.length === 0) return null;
  const index = (percentile / 100) * (sortedArray.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  
  if (lower === upper) {
    return sortedArray[lower];
  }
  
  return sortedArray[lower] * (1 - weight) + sortedArray[upper] * weight;
}

/**
 * 聚合1：P10/P50/P90价格分位数
 * 按SKU、城市、渠道分组，计算价格分位数
 */
async function aggregatePriceBands(conn) {
  console.log('\n📊 聚合1：计算P10/P50/P90价格分位数...');
  
  // 只统计"可比"的数据
  const sql = `
    SELECT 
      skuId,
      cityId,
      channelId,
      pricePerKg
    FROM priceRecords
    WHERE dqStatus = '可比' AND pricePerKg IS NOT NULL
    ORDER BY skuId, cityId, channelId, pricePerKg
  `;
  
  const [rows] = await conn.execute(sql);
  
  // 按skuId-cityId-channelId分组
  const groups = {};
  for (const row of rows) {
    const key = `${row.skuId}-${row.cityId}-${row.channelId}`;
    if (!groups[key]) {
      groups[key] = {
        skuId: row.skuId,
        cityId: row.cityId,
        channelId: row.channelId,
        prices: []
      };
    }
    groups[key].prices.push(parseFloat(row.pricePerKg));
  }
  
  // 计算分位数
  const result = [];
  for (const key in groups) {
    const group = groups[key];
    const prices = group.prices.sort((a, b) => a - b);
    
    result.push({
      skuId: group.skuId,
      cityId: group.cityId,
      channelId: group.channelId,
      sampleCount: prices.length,
      p10: calculatePercentile(prices, 10),
      p50: calculatePercentile(prices, 50),
      p90: calculatePercentile(prices, 90),
      min: Math.min(...prices),
      max: Math.max(...prices),
      avg: prices.reduce((a, b) => a + b, 0) / prices.length
    });
  }
  
  console.log(`   ✓ 生成 ${result.length} 个价格分位数记录`);
  
  return result;
}

/**
 * 聚合2：30天价格趋势
 * 按SKU、城市、日期分组，计算每日平均价
 */
async function aggregatePriceTrend(conn, days = 30) {
  console.log(`\n📈 聚合2：计算${days}天价格趋势...`);
  
  const sql = `
    SELECT 
      skuId,
      cityId,
      channelId,
      DATE(collectedAt) as date,
      AVG(pricePerKg) as avgPrice,
      COUNT(*) as sampleCount
    FROM priceRecords
    WHERE dqStatus = '可比' 
      AND pricePerKg IS NOT NULL
      AND collectedAt >= DATE_SUB(NOW(), INTERVAL ? DAY)
    GROUP BY skuId, cityId, channelId, DATE(collectedAt)
    ORDER BY skuId, cityId, channelId, date
  `;
  
  const [rows] = await conn.execute(sql, [days]);
  
  const result = rows.map(row => ({
    skuId: row.skuId,
    cityId: row.cityId,
    channelId: row.channelId,
    date: row.date,
    avgPrice: parseFloat(row.avgPrice),
    sampleCount: row.sampleCount
  }));
  
  console.log(`   ✓ 生成 ${result.length} 个价格趋势数据点`);
  
  return result;
}

/**
 * 聚合3：城市对比
 * 同一SKU在不同城市的价格对比
 */
async function aggregateCityComparison(conn) {
  console.log('\n🏙️  聚合3：计算城市对比数据...');
  
  const sql = `
    SELECT 
      skuId,
      cityId,
      AVG(pricePerKg) as avgPrice,
      MIN(pricePerKg) as minPrice,
      MAX(pricePerKg) as maxPrice,
      COUNT(*) as sampleCount,
      SUM(salesProxy) as totalSalesProxy,
      COUNT(DISTINCT channelId) as channelCoverage
    FROM priceRecords
    WHERE dqStatus = '可比' AND pricePerKg IS NOT NULL
    GROUP BY skuId, cityId
    ORDER BY skuId, avgPrice
  `;
  
  const [rows] = await conn.execute(sql);
  
  // 计算价格波动系数（标准差/平均值）
  const result = rows.map(row => ({
    skuId: row.skuId,
    cityId: row.cityId,
    avgPrice: parseFloat(row.avgPrice),
    minPrice: parseFloat(row.minPrice),
    maxPrice: parseFloat(row.maxPrice),
    priceRange: parseFloat(row.maxPrice) - parseFloat(row.minPrice),
    sampleCount: row.sampleCount,
    totalSalesProxy: row.totalSalesProxy,
    channelCoverage: row.channelCoverage
  }));
  
  console.log(`   ✓ 生成 ${result.length} 个城市对比记录`);
  
  return result;
}

/**
 * 保存聚合结果到JSON文件
 */
function saveToJson(data, filename) {
  const filepath = path.join(OUTPUT_DIR, filename);
  fs.writeFileSync(filepath, JSON.stringify(data, null, 2), 'utf-8');
  console.log(`   💾 已保存到: ${filepath}`);
}

/**
 * 主函数
 */
async function main() {
  console.log('=== 价格数据聚合工具 ===');
  console.log('连接数据库...');
  
  const conn = await createConnection();
  console.log('✓ 数据库连接成功');
  
  try {
    // 聚合1：价格分位数
    const priceBands = await aggregatePriceBands(conn);
    saveToJson(priceBands, 'price_bands.json');
    
    // 聚合2：价格趋势
    const priceTrend = await aggregatePriceTrend(conn, 30);
    saveToJson(priceTrend, 'price_trend_30d.json');
    
    // 聚合3：城市对比
    const cityComparison = await aggregateCityComparison(conn);
    saveToJson(cityComparison, 'city_comparison.json');
    
    console.log('\n=== 聚合完成 ===');
    console.log(`输出目录: ${OUTPUT_DIR}`);
    
  } finally {
    await conn.end();
    console.log('\n✓ 数据库连接已关闭');
  }
}

main().catch(error => {
  console.error('\n✗ 聚合失败:', error);
  process.exit(1);
});
