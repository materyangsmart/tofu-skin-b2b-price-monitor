/**
 * 基础数据导入脚本
 * 从sku_master_v1.json导入城市、渠道、SKU数据到数据库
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
 * 主函数
 */
async function main() {
  console.log('=== 基础数据导入 ===\n');
  
  // 读取SKU字典
  const skuMasterPath = path.join(__dirname, '../data/sku_master_v1.json');
  const skuMaster = JSON.parse(fs.readFileSync(skuMasterPath, 'utf-8'));
  
  console.log('连接数据库...');
  const conn = await createConnection();
  console.log('✓ 数据库连接成功\n');
  
  try {
    // 1. 导入城市数据
    console.log('📍 导入城市数据...');
    for (const city of skuMaster.cities) {
      await conn.execute(
        'INSERT INTO cities (id, name, province) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE name=VALUES(name), province=VALUES(province)',
        [city.id, city.name, city.province]
      );
    }
    console.log(`   ✓ 导入 ${skuMaster.cities.length} 个城市\n`);
    
    // 2. 导入渠道数据
    console.log('🛒 导入渠道数据...');
    for (const channel of skuMaster.channels) {
      await conn.execute(
        'INSERT INTO channels (id, name, tier) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE name=VALUES(name), tier=VALUES(tier)',
        [channel.id, channel.name, channel.tier]
      );
    }
    console.log(`   ✓ 导入 ${skuMaster.channels.length} 个渠道\n`);
    
    // 3. 导入SKU数据
    console.log('📦 导入SKU数据...');
    for (const sku of skuMaster.skus) {
      await conn.execute(
        `INSERT INTO skus (id, productType, productForm, storageMethod, packaging, netWeightG, description) 
         VALUES (?, ?, ?, ?, ?, ?, ?) 
         ON DUPLICATE KEY UPDATE 
           productType=VALUES(productType), 
           productForm=VALUES(productForm), 
           storageMethod=VALUES(storageMethod), 
           packaging=VALUES(packaging), 
           netWeightG=VALUES(netWeightG), 
           description=VALUES(description)`,
        [
          sku.id,
          sku.product_type,
          sku.product_form,
          sku.storage_method,
          sku.packaging,
          sku.net_weight_g,
          sku.description
        ]
      );
    }
    console.log(`   ✓ 导入 ${skuMaster.skus.length} 个SKU\n`);
    
    // 4. 导入SKU别名数据
    console.log('🏷️  导入SKU别名数据...');
    for (const alias of skuMaster.sku_aliases) {
      await conn.execute(
        'INSERT INTO skuAliases (skuId, aliasName, source) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE source=VALUES(source)',
        [alias.sku_id, alias.alias, alias.source]
      );
    }
    console.log(`   ✓ 导入 ${skuMaster.sku_aliases.length} 个SKU别名\n`);
    
    console.log('=== 导入完成 ===');
    
  } finally {
    await conn.end();
    console.log('\n✓ 数据库连接已关闭');
  }
}

main().catch(error => {
  console.error('\n✗ 导入失败:', error);
  process.exit(1);
});
