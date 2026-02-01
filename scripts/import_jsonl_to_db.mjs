/**
 * JSONL数据导入脚本 - 将采集的JSONL文件导入到数据库
 * 
 * 特性：
 * - 幂等：基于sourceUrlHash + collectedAt去重
 * - dqStatus写入：保留数据质量标注
 * - 失败行隔离：记录失败行到单独的日志文件
 * 
 * 使用方式：
 * node import_jsonl_to_db.mjs --file=data/raw_prices/1688_杭州_2026-02-01T09-34-04.jsonl
 * node import_jsonl_to_db.mjs --dir=data/raw_prices  # 导入目录下所有JSONL文件
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 数据库连接配置
const DB_CONFIG = {
  uri: process.env.DATABASE_URL
};

// 失败日志目录
const FAILED_LOG_DIR = path.join(__dirname, '../data/import_failed');
if (!fs.existsSync(FAILED_LOG_DIR)) {
  fs.mkdirSync(FAILED_LOG_DIR, { recursive: true });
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
 * 读取JSONL文件
 */
function readJsonl(filepath) {
  const content = fs.readFileSync(filepath, 'utf-8');
  const lines = content.trim().split('\n');
  return lines.map((line, index) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      console.warn(`⚠ 第${index + 1}行解析失败:`, error.message);
      return null;
    }
  }).filter(Boolean);
}

/**
 * 查找或创建城市
 */
async function ensureCity(conn, cityName, province) {
  const [rows] = await conn.execute(
    'SELECT id FROM cities WHERE name = ?',
    [cityName]
  );
  
  if (rows.length > 0) {
    return rows[0].id;
  }
  
  const [result] = await conn.execute(
    'INSERT INTO cities (name, province) VALUES (?, ?)',
    [cityName, province || '未知']
  );
  
  return result.insertId;
}

/**
 * 查找或创建渠道
 */
async function ensureChannel(conn, channelName, tier) {
  const [rows] = await conn.execute(
    'SELECT id FROM channels WHERE name = ?',
    [channelName]
  );
  
  if (rows.length > 0) {
    return rows[0].id;
  }
  
  const [result] = await conn.execute(
    'INSERT INTO channels (name, tier) VALUES (?, ?)',
    [channelName, tier || '1']
  );
  
  return result.insertId;
}

/**
 * 检查记录是否已存在（基于sourceUrlHash + collectedAt）
 */
async function recordExists(conn, sourceUrlHash, collectedAt) {
  const [rows] = await conn.execute(
    'SELECT id FROM priceRecords WHERE sourceUrlHash = ? AND collectedAt = ?',
    [sourceUrlHash, collectedAt]
  );
  
  return rows.length > 0;
}

/**
 * 插入价格记录
 */
async function insertPriceRecord(conn, record) {
  const sql = `
    INSERT INTO priceRecords (
      channelId, cityId, skuId, storeId, productName,
      originalPrice, couponPrice, promotionTag, shippingFee,
      originalUnit, originalUnitValue, pricePerKg,
      sourceUrl, sourceSkuId, sourceUrlHash,
      salesProxy, stockStatus, dqStatus, dqReason,
      collectedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  
  const values = [
    record.channelId,
    record.cityId,
    record.skuId,
    record.storeId || null,
    record.productName,
    record.originalPrice,
    record.couponPrice || null,
    record.promotionTag || null,
    record.shippingFee || 0,
    record.originalUnit,
    record.originalUnitValue,
    record.pricePerKg,
    record.sourceUrl || null,
    record.sourceSkuId || null,
    record.sourceUrlHash,
    record.salesProxy || 0,
    record.stockStatus || '有货',
    record.dqStatus || '待人工标注',
    record.dqReason || null,
    record.collectedAt
  ];
  
  await conn.execute(sql, values);
}

/**
 * 导入单个JSONL文件
 */
async function importFile(conn, filepath) {
  console.log(`\n📂 导入文件: ${path.basename(filepath)}`);
  
  const records = readJsonl(filepath);
  console.log(`   总记录数: ${records.length}`);
  
  let insertedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const failedRecords = [];
  
  for (const record of records) {
    try {
      // 检查是否已存在（幂等性）
      if (await recordExists(conn, record.sourceUrlHash, record.collectedAt)) {
        skippedCount++;
        continue;
      }
      
      // 确保城市和渠道存在
      if (!record.cityId) {
        record.cityId = await ensureCity(conn, record.cityName, '未知');
      }
      if (!record.channelId) {
        record.channelId = await ensureChannel(conn, record.channelName, '1');
      }
      
      // 插入记录
      await insertPriceRecord(conn, record);
      insertedCount++;
      
    } catch (error) {
      failedCount++;
      failedRecords.push({
        record,
        error: error.message
      });
      console.error(`   ✗ 插入失败:`, error.message);
    }
  }
  
  // 保存失败记录到日志
  if (failedRecords.length > 0) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
    const failedLogPath = path.join(
      FAILED_LOG_DIR,
      `failed_${path.basename(filepath, '.jsonl')}_${timestamp}.json`
    );
    fs.writeFileSync(failedLogPath, JSON.stringify(failedRecords, null, 2), 'utf-8');
    console.log(`   ⚠ 失败记录已保存到: ${failedLogPath}`);
  }
  
  console.log(`   ✓ 插入: ${insertedCount} | 跳过: ${skippedCount} | 失败: ${failedCount}`);
  
  return { insertedCount, skippedCount, failedCount };
}

/**
 * 导入目录下所有JSONL文件
 */
async function importDirectory(conn, dirpath) {
  const files = fs.readdirSync(dirpath)
    .filter(f => f.endsWith('.jsonl'))
    .map(f => path.join(dirpath, f));
  
  console.log(`\n📁 发现 ${files.length} 个JSONL文件`);
  
  let totalInserted = 0;
  let totalSkipped = 0;
  let totalFailed = 0;
  
  for (const file of files) {
    const stats = await importFile(conn, file);
    totalInserted += stats.insertedCount;
    totalSkipped += stats.skippedCount;
    totalFailed += stats.failedCount;
  }
  
  return { totalInserted, totalSkipped, totalFailed };
}

/**
 * 主函数
 */
async function main() {
  const args = process.argv.slice(2);
  const fileArg = args.find(a => a.startsWith('--file='));
  const dirArg = args.find(a => a.startsWith('--dir='));
  
  if (!fileArg && !dirArg) {
    console.error('用法:');
    console.error('  node import_jsonl_to_db.mjs --file=<JSONL文件路径>');
    console.error('  node import_jsonl_to_db.mjs --dir=<JSONL目录路径>');
    process.exit(1);
  }
  
  console.log('=== JSONL数据导入工具 ===\n');
  console.log('连接数据库...');
  
  const conn = await createConnection();
  console.log('✓ 数据库连接成功\n');
  
  try {
    let stats;
    
    if (fileArg) {
      const filepath = fileArg.split('=')[1];
      stats = await importFile(conn, filepath);
    } else {
      const dirpath = dirArg.split('=')[1];
      stats = await importDirectory(conn, dirpath);
    }
    
    console.log('\n=== 导入完成 ===');
    console.log(`总插入: ${stats.totalInserted || stats.insertedCount}`);
    console.log(`总跳过: ${stats.totalSkipped || stats.skippedCount}`);
    console.log(`总失败: ${stats.totalFailed || stats.failedCount}`);
    
  } finally {
    await conn.end();
    console.log('\n✓ 数据库连接已关闭');
  }
}

main().catch(error => {
  console.error('\n✗ 导入失败:', error);
  process.exit(1);
});
