#!/usr/bin/env node
/**
 * B端平台模拟数据采集脚本
 * 
 * 支持渠道：望家欢、菜亿箩、美菜、快驴
 * 采集范围：9城 × 4渠道 × 12SKU
 * 
 * 使用方式：
 * node scripts/collect_b2b_mock.mjs
 */

import mysql from 'mysql2/promise';
import crypto from 'crypto';

// 数据库连接
async function getConnection() {
  return await mysql.createConnection(process.env.DATABASE_URL);
}

// 生成URL哈希
function generateUrlHash(url) {
  return crypto.createHash('md5').update(url).digest('hex');
}

// 主函数
async function main() {
  console.log('📊 开始B端平台模拟数据采集...\n');
  
  const conn = await getConnection();
  
  try {
    // 1. 获取城市列表
    const [cities] = await conn.query('SELECT * FROM cities ORDER BY id');
    console.log(`1️⃣ 城市列表: ${cities.length}个`);
    cities.forEach(c => console.log(`   - ${c.name}`));
    
    // 2. 获取B端渠道列表（Tier 1）
    const [channels] = await conn.query('SELECT * FROM channels WHERE tier = 1 ORDER BY id');
    console.log(`\n2️⃣ B端渠道: ${channels.length}个`);
    channels.forEach(c => console.log(`   - ${c.name} (${c.type})`));
    
    // 3. 获取SKU列表
    const [skus] = await conn.query('SELECT * FROM skus ORDER BY id');
    console.log(`\n3️⃣ SKU列表: ${skus.length}个\n`);
    
    // 4. 生成模拟数据
    console.log('4️⃣ 生成模拟数据...');
    
    let totalRecords = 0;
    const batchSize = 100;
    let batch = [];
    
    for (const city of cities) {
      for (const channel of channels) {
        console.log(`   采集: ${city.name} - ${channel.name}`);
        
        for (const sku of skus) {
          // 基准价格
          const basePrice = sku.productType === '千张' ? 18 : 25;
          const channelFactor = 0.85 + Math.random() * 0.15; // B端价格85%-100%
          const cityFactor = 0.9 + Math.random() * 0.2; // 城市差异±10%
          
          // 生成价格
          const pricePerKg = (basePrice * channelFactor * cityFactor).toFixed(2);
          const originalPrice = (pricePerKg * sku.netWeightG / 1000).toFixed(2);
          
          // B端业务字段
          const pricingContext = ['集采价', '合同价', '公开价'][Math.floor(Math.random() * 3)];
          const accountRole = ['食堂', '餐饮', '企业'][Math.floor(Math.random() * 3)];
          const deliveryIncluded = Math.random() > 0.3; // 70%含配送
          const deliveryFeeNote = deliveryIncluded 
            ? '免费配送' 
            : `配送费另计，约${(5 + Math.random() * 10).toFixed(0)}元`;
          
          // 生成URL
          const sourceUrl = `https://${channel.name}.com/item/${sku.id}_${city.id}.html`;
          const sourceUrlHash = generateUrlHash(sourceUrl);
          
          // 构建记录
          const record = {
            channelId: channel.id,
            cityId: city.id,
            skuId: sku.id,
            productName: `${sku.productType}-${sku.productForm}-${sku.storageMethod}-${sku.packaging}-${sku.netWeightG}g`,
            originalPrice: parseFloat(originalPrice),
            couponPrice: null,
            promotionTag: null,
            shippingFee: deliveryIncluded ? 0 : parseFloat((5 + Math.random() * 10).toFixed(2)),
            originalUnit: `${sku.netWeightG}g`,
            originalUnitValue: sku.netWeightG,
            pricePerKg: parseFloat(pricePerKg),
            sourceUrl,
            sourceSkuId: `${channel.name}_${sku.id}_${city.id}`,
            sourceUrlHash,
            requestMethod: 'mock',
            pricingContext,
            accountRole,
            deliveryIncluded,
            deliveryFeeNote,
            salesProxy: Math.floor(1000 + Math.random() * 10000),
            stockStatus: '有货',
            dqStatus: '可比',
            dqReason: null,
            collectedAt: new Date()
          };
          
          batch.push(record);
          totalRecords++;
          
          // 批量插入
          if (batch.length >= batchSize) {
            await insertBatch(conn, batch);
            batch = [];
          }
        }
      }
    }
    
    // 插入剩余记录
    if (batch.length > 0) {
      await insertBatch(conn, batch);
    }
    
    console.log(`\n✅ 采集完成！共生成 ${totalRecords} 条记录`);
    console.log(`   - 城市: ${cities.length}个`);
    console.log(`   - 渠道: ${channels.length}个`);
    console.log(`   - SKU: ${skus.length}个`);
    console.log(`   - 平均每城每渠道: ${(totalRecords / cities.length / channels.length).toFixed(0)}条\n`);
    
  } finally {
    await conn.end();
  }
}

// 批量插入记录
async function insertBatch(conn, records) {
  if (records.length === 0) return;
  
  const fields = [
    'channelId', 'cityId', 'skuId', 'productName',
    'originalPrice', 'couponPrice', 'promotionTag', 'shippingFee',
    'originalUnit', 'originalUnitValue', 'pricePerKg',
    'sourceUrl', 'sourceSkuId', 'sourceUrlHash', 'requestMethod',
    'pricingContext', 'accountRole', 'deliveryIncluded', 'deliveryFeeNote',
    'salesProxy', 'stockStatus', 'dqStatus', 'dqReason', 'collectedAt'
  ];
  
  const placeholders = records.map(() => 
    `(${fields.map(() => '?').join(', ')})`
  ).join(', ');
  
  const values = records.flatMap(r => fields.map(f => r[f]));
  
  const sql = `
    INSERT INTO priceRecords (${fields.join(', ')})
    VALUES ${placeholders}
  `;
  
  await conn.query(sql, values);
}

main().catch(console.error);
