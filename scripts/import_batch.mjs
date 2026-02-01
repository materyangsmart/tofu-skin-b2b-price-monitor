/**
 * 批量导入脚本 - 优化大量数据导入性能
 * 
 * 使用批量插入(batch insert)提升性能
 * 
 * 使用方式：
 * node import_batch.mjs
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

// 批量插入大小
const BATCH_SIZE = 100;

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
 * 批量插入价格记录
 */
async function batchInsertPriceRecords(conn, records) {
  if (records.length === 0) return 0;
  
  const sql = `
    INSERT INTO priceRecords (
      channelId, cityId, skuId, productName, originalPrice, couponPrice,
      promotionTag, shippingFee, originalUnit, originalUnitValue,
      pricePerKg, sourceUrl, sourceSkuId, sourceUrlHash,
      salesProxy, stockStatus, dqStatus, dqReason, collectedAt
    ) VALUES ?
    ON DUPLICATE KEY UPDATE
      originalPrice = VALUES(originalPrice),
      pricePerKg = VALUES(pricePerKg),
      salesProxy = VALUES(salesProxy),
      stockStatus = VALUES(stockStatus)
  `;
  
  const values = records.map(r => [
    r.channelId,
    r.cityId,
    r.skuId,
    r.productName,
    r.originalPrice,
    r.couponPrice,
    r.promotionTag,
    r.shippingFee,
    r.originalUnit,
    r.originalUnitValue,
    r.pricePerKg,
    r.sourceUrl,
    r.sourceSkuId,
    r.sourceUrlHash,
    r.salesProxy,
    r.stockStatus,
    r.dqStatus,
    r.dqReason,
    r.collectedAt
  ]);
  
  await conn.query(sql, [values]);
  return records.length;
}

/**
 * 读取所有JSONL文件
 */
function readAllJSONLFiles(dirpath) {
  const files = fs.readdirSync(dirpath)
    .filter(f => f.endsWith('.jsonl'))
    .map(f => path.join(dirpath, f));
  
  const allRecords = [];
  
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf-8');
    const lines = content.trim().split('\n').filter(line => line.trim());
    
    for (const line of lines) {
      try {
        const record = JSON.parse(line);
        allRecords.push(record);
      } catch (error) {
        console.error(`解析失败 ${file}:`, error.message);
      }
    }
  }
  
  return allRecords;
}

/**
 * 主函数
 */
async function main() {
  console.log('=== 批量数据导入 ===\n');
  
  const dataDir = path.join(__dirname, '../data/raw_prices');
  
  console.log('📂 读取JSONL文件...');
  const records = readAllJSONLFiles(dataDir);
  console.log(`   ✓ 读取 ${records.length} 条记录\n`);
  
  console.log('连接数据库...');
  const conn = await createConnection();
  console.log('✓ 数据库连接成功\n');
  
  try {
    console.log('📥 批量导入数据...');
    
    let totalInserted = 0;
    const batches = Math.ceil(records.length / BATCH_SIZE);
    
    for (let i = 0; i < batches; i++) {
      const start = i * BATCH_SIZE;
      const end = Math.min(start + BATCH_SIZE, records.length);
      const batch = records.slice(start, end);
      
      const inserted = await batchInsertPriceRecords(conn, batch);
      totalInserted += inserted;
      
      const progress = ((i + 1) / batches * 100).toFixed(1);
      process.stdout.write(`\r   进度: ${progress}% (${totalInserted}/${records.length})`);
    }
    
    console.log('\n\n=== 导入完成 ===');
    console.log(`总插入: ${totalInserted}`);
    
    // 统计数据
    console.log('\n📊 数据统计:');
    const [rows] = await conn.query(`
      SELECT 
        c.name as cityName,
        ch.name as channelName,
        COUNT(*) as recordCount,
        SUM(CASE WHEN dqStatus = '可比' THEN 1 ELSE 0 END) as comparableCount
      FROM priceRecords pr
      JOIN cities c ON pr.cityId = c.id
      JOIN channels ch ON pr.channelId = ch.id
      GROUP BY c.name, ch.name
      ORDER BY c.name, ch.name
    `);
    
    console.log('\n城市 | 渠道 | 总记录 | 可比记录');
    console.log('-----|------|--------|----------');
    for (const row of rows) {
      console.log(`${row.cityName} | ${row.channelName} | ${row.recordCount} | ${row.comparableCount}`);
    }
    
  } finally {
    await conn.end();
    console.log('\n✓ 数据库连接已关闭');
  }
}

main().catch(error => {
  console.error('\n✗ 导入失败:', error);
  process.exit(1);
});
