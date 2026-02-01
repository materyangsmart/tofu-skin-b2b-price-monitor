#!/usr/bin/env node
/**
 * 导入人工导出的价格数据
 * 
 * 使用方式：
 * node scripts/import_manual_prices.mjs <excel_file_path>
 * 
 * 示例：
 * node scripts/import_manual_prices.mjs data/prices_2026-02-01.xlsx
 */

import XLSX from 'xlsx';
import mysql from 'mysql2/promise';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 数据库连接
async function getConnection() {
  return await mysql.createConnection(process.env.DATABASE_URL);
}

// 字段映射
const FIELD_MAPPING = {
  '采集日期': 'collectedAt',
  '渠道名称': 'channelName',
  '城市': 'cityName',
  '商品名称': 'productName',
  '规格': 'specification',
  '价格': 'price',
  '单位': 'unit',
  '库存状态': 'stockStatus',
  '价格语境': 'pricingContext',
  '账户角色': 'accountRole',
  '是否含配送': 'deliveryIncluded',
  '配送费说明': 'deliveryFeeNote',
  '商品链接': 'sourceUrl',
  '备注': 'note'
};

// 价格语境映射
const PRICING_CONTEXT_MAP = {
  '集采价': '集采价',
  '合同价': '合同价',
  '公开价': '公开价',
  '活动价': '活动价',
  '未知': '未知'
};

// 账户角色映射
const ACCOUNT_ROLE_MAP = {
  '食堂': '食堂',
  '餐饮': '餐饮',
  '企业': '企业',
  '个人': '个人',
  '未知': '未知'
};

// 库存状态映射
const STOCK_STATUS_MAP = {
  '有货': '有货',
  '无货': '无货',
  '缺货': '缺货'
};

/**
 * 读取Excel文件
 */
function readExcelFile(filePath) {
  console.log(`📖 读取Excel文件: ${filePath}\n`);
  
  const workbook = XLSX.readFile(filePath);
  const sheetName = workbook.SheetNames[0]; // 读取第一个sheet
  const worksheet = workbook.Sheets[sheetName];
  
  // 转换为JSON
  const data = XLSX.utils.sheet_to_json(worksheet);
  
  console.log(`✅ 读取成功，共${data.length}条记录\n`);
  
  return data;
}

/**
 * 验证数据
 */
function validateData(data) {
  console.log('🔍 验证数据...\n');
  
  const errors = [];
  const requiredFields = ['采集日期', '渠道名称', '城市', '商品名称', '规格', '价格', '单位', '库存状态', '价格语境', '账户角色', '是否含配送'];
  
  data.forEach((row, index) => {
    const rowNum = index + 2; // Excel行号（从2开始，因为第1行是表头）
    
    // 检查必填字段
    requiredFields.forEach(field => {
      if (!row[field] || row[field] === '') {
        errors.push(`第${rowNum}行：缺少必填字段"${field}"`);
      }
    });
    
    // 验证价格格式
    if (row['价格'] && isNaN(parseFloat(row['价格']))) {
      errors.push(`第${rowNum}行：价格格式错误，应为数字`);
    }
    
    // 验证日期格式
    if (row['采集日期']) {
      const dateStr = row['采集日期'].toString();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        errors.push(`第${rowNum}行：日期格式错误，应为YYYY-MM-DD`);
      }
    }
    
    // 验证价格语境
    if (row['价格语境'] && !PRICING_CONTEXT_MAP[row['价格语境']]) {
      errors.push(`第${rowNum}行：价格语境"${row['价格语境']}"不在可选值范围内`);
    }
    
    // 验证账户角色
    if (row['账户角色'] && !ACCOUNT_ROLE_MAP[row['账户角色']]) {
      errors.push(`第${rowNum}行：账户角色"${row['账户角色']}"不在可选值范围内`);
    }
    
    // 验证库存状态
    if (row['库存状态'] && !STOCK_STATUS_MAP[row['库存状态']]) {
      errors.push(`第${rowNum}行：库存状态"${row['库存状态']}"不在可选值范围内`);
    }
    
    // 验证是否含配送
    if (row['是否含配送'] && !['是', '否'].includes(row['是否含配送'])) {
      errors.push(`第${rowNum}行：是否含配送应为"是"或"否"`);
    }
  });
  
  if (errors.length > 0) {
    console.error('❌ 数据验证失败:\n');
    errors.forEach(err => console.error(`  - ${err}`));
    console.error('');
    return false;
  }
  
  console.log('✅ 数据验证通过\n');
  return true;
}

/**
 * 匹配SKU
 */
async function matchSKU(conn, productName, specification) {
  // 简单匹配逻辑：根据商品名称和规格匹配SKU
  const [skus] = await conn.query(`
    SELECT id, productName, netWeightG, packagingUnit
    FROM skus
    WHERE productName LIKE ?
  `, [`%${productName}%`]);
  
  if (skus.length === 0) {
    return null;
  }
  
  // TODO: 更精确的匹配逻辑（解析规格字符串，匹配净重和包装单位）
  return skus[0].id;
}

/**
 * 获取或创建渠道ID
 */
async function getOrCreateChannel(conn, channelName) {
  const [channels] = await conn.query('SELECT id FROM channels WHERE name = ?', [channelName]);
  
  if (channels.length > 0) {
    return channels[0].id;
  }
  
  // 如果渠道不存在，返回null（需要手动创建）
  return null;
}

/**
 * 获取城市ID
 */
async function getCityId(conn, cityName) {
  const [cities] = await conn.query('SELECT id FROM cities WHERE name = ?', [cityName]);
  
  if (cities.length === 0) {
    return null;
  }
  
  return cities[0].id;
}

/**
 * 导入数据到数据库
 */
async function importData(data) {
  console.log('💾 导入数据到数据库...\n');
  
  const conn = await getConnection();
  
  try {
    let successCount = 0;
    let failCount = 0;
    const errors = [];
    
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      const rowNum = i + 2;
      
      try {
        // 获取渠道ID
        const channelId = await getOrCreateChannel(conn, row['渠道名称']);
        if (!channelId) {
          errors.push(`第${rowNum}行：渠道"${row['渠道名称']}"不存在`);
          failCount++;
          continue;
        }
        
        // 获取城市ID
        const cityId = await getCityId(conn, row['城市']);
        if (!cityId) {
          errors.push(`第${rowNum}行：城市"${row['城市']}"不存在`);
          failCount++;
          continue;
        }
        
        // 匹配SKU
        const skuId = await matchSKU(conn, row['商品名称'], row['规格']);
        if (!skuId) {
          errors.push(`第${rowNum}行：无法匹配SKU（商品名称：${row['商品名称']}，规格：${row['规格']}）`);
          failCount++;
          continue;
        }
        
        // 计算价格/kg
        const price = parseFloat(row['价格']);
        // TODO: 根据单位和规格计算pricePerKg
        const pricePerKg = price; // 简化处理，实际需要单位换算
        
        // 生成sourceUrl哈希
        const sourceUrl = row['商品链接'] || `manual-import-${row['渠道名称']}-${row['商品名称']}-${row['规格']}`;
        const sourceUrlHash = crypto.createHash('md5').update(sourceUrl).digest('hex');
        
        // 插入价格记录
        await conn.query(`
          INSERT INTO priceRecords (
            channelId, cityId, skuId, pricePerKg, stockStatus, dqStatus,
            sourceUrl, sourceSkuId, sourceUrlHash, requestMethod, collectedAt,
            pricingContext, accountRole, deliveryIncluded, deliveryFeeNote
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          channelId,
          cityId,
          skuId,
          pricePerKg,
          STOCK_STATUS_MAP[row['库存状态']],
          '待人工标注', // 人工导入的数据需要人工标注数据质量
          sourceUrl,
          `manual-${Date.now()}-${i}`, // 生成唯一的sourceSkuId
          sourceUrlHash,
          'manual', // 请求方式标记为manual
          new Date(row['采集日期']),
          PRICING_CONTEXT_MAP[row['价格语境']],
          ACCOUNT_ROLE_MAP[row['账户角色']],
          row['是否含配送'] === '是',
          row['配送费说明'] || null
        ]);
        
        successCount++;
        
      } catch (error) {
        errors.push(`第${rowNum}行：导入失败 - ${error.message}`);
        failCount++;
      }
    }
    
    console.log('✅ 导入完成！\n');
    console.log(`📊 导入统计:`);
    console.log(`  - 成功: ${successCount}条`);
    console.log(`  - 失败: ${failCount}条`);
    
    if (errors.length > 0) {
      console.log('\n❌ 错误详情:');
      errors.forEach(err => console.log(`  - ${err}`));
    }
    
  } finally {
    await conn.end();
  }
}

/**
 * 主函数
 */
async function main() {
  const args = process.argv.slice(2);
  
  if (args.length === 0) {
    console.error('❌ 缺少参数：Excel文件路径\n');
    console.log('使用方式:');
    console.log('  node scripts/import_manual_prices.mjs <excel_file_path>\n');
    console.log('示例:');
    console.log('  node scripts/import_manual_prices.mjs data/prices_2026-02-01.xlsx\n');
    process.exit(1);
  }
  
  const filePath = args[0];
  
  console.log('📦 人工价格数据导入工具\n');
  console.log('='.repeat(60) + '\n');
  
  try {
    // 读取Excel
    const data = readExcelFile(filePath);
    
    // 验证数据
    if (!validateData(data)) {
      process.exit(1);
    }
    
    // 导入数据
    await importData(data);
    
    console.log('\n' + '='.repeat(60));
    console.log('✅ 导入流程完成！\n');
    
  } catch (error) {
    console.error('\n❌ 导入失败:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

main();
