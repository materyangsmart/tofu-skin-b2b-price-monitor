/**
 * 千张/千张结价格数据采集框架
 * 输出格式：JSONL (每行一个JSON对象)
 * 
 * 使用方式：
 * node collector.mjs --channel=1688 --city=杭州
 * node collector.mjs --channel=京东 --city=苏州
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 加载SKU字典
const skuMaster = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/sku_master_v1.json'), 'utf-8')
);

// 输出目录
const OUTPUT_DIR = path.join(__dirname, '../data/raw_prices');
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

/**
 * 单位换算逻辑
 * @param {string} originalUnit - 原始单位（如"500g", "1斤", "1件"）
 * @returns {number} - 换算后的克数
 */
function parseUnitToGrams(originalUnit) {
  const rules = skuMaster.unit_conversion_rules;
  
  // 匹配克（g）
  const gMatch = originalUnit.match(/(\d+(?:\.\d+)?)\s*g/i);
  if (gMatch) return parseFloat(gMatch[1]);
  
  // 匹配千克（kg）
  const kgMatch = originalUnit.match(/(\d+(?:\.\d+)?)\s*kg/i);
  if (kgMatch) return parseFloat(kgMatch[1]) * 1000;
  
  // 匹配斤
  const jinMatch = originalUnit.match(/(\d+(?:\.\d+)?)\s*斤/);
  if (jinMatch) return parseFloat(jinMatch[1]) * 500;
  
  // 匹配两
  const liangMatch = originalUnit.match(/(\d+(?:\.\d+)?)\s*两/);
  if (liangMatch) return parseFloat(liangMatch[1]) * 50;
  
  // 匹配件（使用默认值）
  const jianMatch = originalUnit.match(/(\d+)\s*件/);
  if (jianMatch) return parseFloat(jianMatch[1]) * rules.件_default_g;
  
  // 无法识别，返回null
  return null;
}

/**
 * 计算元/kg价格
 * @param {number} price - 原始价格（元）
 * @param {number} weightG - 重量（克）
 * @returns {number|null} - 元/kg价格
 */
function calculatePricePerKg(price, weightG) {
  if (!weightG || weightG <= 0) return null;
  return (price / weightG * 1000).toFixed(2);
}

/**
 * SKU匹配逻辑（基于商品名称和规格）
 * @param {string} productName - 商品名称
 * @param {number} weightG - 重量（克）
 * @returns {number|null} - 匹配的SKU ID
 */
function matchSku(productName, weightG) {
  const name = productName.toLowerCase();
  
  // 判断商品类型
  let productType = null;
  if (name.includes('千张结') || name.includes('豆腐结')) {
    productType = '千张结';
  } else if (name.includes('千张') || name.includes('百叶') || name.includes('豆腐皮') || name.includes('干豆腐')) {
    productType = '千张';
  }
  
  if (!productType) return null;
  
  // 判断形态
  let productForm = '鲜';
  if (name.includes('偏干') || name.includes('干制')) {
    productForm = '偏干';
  }
  
  // 判断保存方式
  let storageMethod = '冷藏';
  if (name.includes('冷冻')) {
    storageMethod = '冷冻';
  } else if (name.includes('常温')) {
    storageMethod = '常温';
  }
  
  // 判断包装
  let packaging = '袋装';
  if (name.includes('散装')) {
    packaging = '散装';
  } else if (name.includes('真空')) {
    packaging = '真空';
  } else if (name.includes('盒装')) {
    packaging = '盒装';
  }
  
  // 在SKU字典中查找最接近的匹配
  const candidates = skuMaster.skus.filter(sku => 
    sku.product_type === productType &&
    sku.product_form === productForm &&
    sku.storage_method === storageMethod &&
    sku.packaging === packaging
  );
  
  if (candidates.length === 0) return null;
  
  // 找到重量最接近的SKU
  let bestMatch = candidates[0];
  let minDiff = Math.abs(candidates[0].net_weight_g - weightG);
  
  for (const sku of candidates) {
    const diff = Math.abs(sku.net_weight_g - weightG);
    if (diff < minDiff) {
      minDiff = diff;
      bestMatch = sku;
    }
  }
  
  // 如果重量差异超过20%，标记为待人工标注
  const diffPercent = minDiff / weightG;
  if (diffPercent > 0.2) {
    return { skuId: bestMatch.id, dqStatus: '待人工标注', dqReason: `重量差异${(diffPercent * 100).toFixed(1)}%` };
  }
  
  return { skuId: bestMatch.id, dqStatus: '可比', dqReason: null };
}

/**
 * 1688采集器（模拟）
 */
async function collect1688(cityName) {
  console.log(`[1688] 开始采集 ${cityName} 的千张/千张结价格数据...`);
  
  // 模拟采集数据（实际应调用1688 API或爬虫）
  const mockData = [
    {
      productName: '新鲜千张 豆腐皮 500g袋装',
      originalPrice: 8.50,
      originalUnit: '500g',
      sourceUrl: 'https://detail.1688.com/offer/123456.html',
      sourceSkuId: '1688_123456',
      salesProxy: 1250,
      stockStatus: '有货',
      promotionTag: null,
      couponPrice: null,
      shippingFee: 0
    },
    {
      productName: '千张结 豆制品 1kg装',
      originalPrice: 15.80,
      originalUnit: '1kg',
      sourceUrl: 'https://detail.1688.com/offer/123457.html',
      sourceSkuId: '1688_123457',
      salesProxy: 890,
      stockStatus: '有货',
      promotionTag: '满50减5',
      couponPrice: 14.80,
      shippingFee: 0
    }
  ];
  
  const channel = skuMaster.channels.find(c => c.name === '1688');
  const city = skuMaster.cities.find(c => c.name === cityName);
  
  if (!channel || !city) {
    console.error(`渠道或城市未找到: 1688, ${cityName}`);
    return [];
  }
  
  const records = [];
  const collectedAt = new Date().toISOString();
  
  for (const item of mockData) {
    const weightG = parseUnitToGrams(item.originalUnit);
    if (!weightG) {
      console.warn(`无法解析单位: ${item.originalUnit}`);
      continue;
    }
    
    const pricePerKg = calculatePricePerKg(item.originalPrice, weightG);
    const skuMatch = matchSku(item.productName, weightG);
    
    const record = {
      channelId: channel.id,
      channelName: channel.name,
      cityId: city.id,
      cityName: city.name,
      skuId: skuMatch?.skuId || null,
      productName: item.productName,
      originalPrice: item.originalPrice,
      couponPrice: item.couponPrice,
      promotionTag: item.promotionTag,
      shippingFee: item.shippingFee,
      originalUnit: item.originalUnit,
      originalUnitValue: weightG,
      pricePerKg: pricePerKg,
      sourceUrl: item.sourceUrl,
      sourceSkuId: item.sourceSkuId,
      sourceUrlHash: Buffer.from(item.sourceUrl).toString('base64').substring(0, 32),
      salesProxy: item.salesProxy,
      stockStatus: item.stockStatus,
      dqStatus: skuMatch?.dqStatus || '待人工标注',
      dqReason: skuMatch?.dqReason || (skuMatch ? null : 'SKU匹配失败'),
      collectedAt: collectedAt
    };
    
    records.push(record);
  }
  
  return records;
}

/**
 * 京东采集器（模拟）
 */
async function collectJD(cityName) {
  console.log(`[京东] 开始采集 ${cityName} 的千张/千张结价格数据...`);
  
  // 模拟采集数据
  const mockData = [
    {
      productName: '千张豆腐皮 新鲜冷藏 1kg',
      originalPrice: 18.90,
      originalUnit: '1kg',
      sourceUrl: 'https://item.jd.com/100012345678.html',
      sourceSkuId: 'jd_100012345678',
      salesProxy: 3200,
      stockStatus: '有货',
      promotionTag: 'Plus会员9折',
      couponPrice: 17.01,
      shippingFee: 0
    },
    {
      productName: '千张结 豆制品 500g袋装',
      originalPrice: 12.50,
      originalUnit: '500g',
      sourceUrl: 'https://item.jd.com/100012345679.html',
      sourceSkuId: 'jd_100012345679',
      salesProxy: 1580,
      stockStatus: '有货',
      promotionTag: null,
      couponPrice: null,
      shippingFee: 0
    }
  ];
  
  const channel = skuMaster.channels.find(c => c.name === '京东');
  const city = skuMaster.cities.find(c => c.name === cityName);
  
  if (!channel || !city) {
    console.error(`渠道或城市未找到: 京东, ${cityName}`);
    return [];
  }
  
  const records = [];
  const collectedAt = new Date().toISOString();
  
  for (const item of mockData) {
    const weightG = parseUnitToGrams(item.originalUnit);
    if (!weightG) {
      console.warn(`无法解析单位: ${item.originalUnit}`);
      continue;
    }
    
    const pricePerKg = calculatePricePerKg(item.originalPrice, weightG);
    const skuMatch = matchSku(item.productName, weightG);
    
    const record = {
      channelId: channel.id,
      channelName: channel.name,
      cityId: city.id,
      cityName: city.name,
      skuId: skuMatch?.skuId || null,
      productName: item.productName,
      originalPrice: item.originalPrice,
      couponPrice: item.couponPrice,
      promotionTag: item.promotionTag,
      shippingFee: item.shippingFee,
      originalUnit: item.originalUnit,
      originalUnitValue: weightG,
      pricePerKg: pricePerKg,
      sourceUrl: item.sourceUrl,
      sourceSkuId: item.sourceSkuId,
      sourceUrlHash: Buffer.from(item.sourceUrl).toString('base64').substring(0, 32),
      salesProxy: item.salesProxy,
      stockStatus: item.stockStatus,
      dqStatus: skuMatch?.dqStatus || '待人工标注',
      dqReason: skuMatch?.dqReason || (skuMatch ? null : 'SKU匹配失败'),
      collectedAt: collectedAt
    };
    
    records.push(record);
  }
  
  return records;
}

/**
 * 保存采集结果到JSONL文件
 */
function saveToJsonl(records, channelName, cityName) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
  const filename = `${channelName}_${cityName}_${timestamp}.jsonl`;
  const filepath = path.join(OUTPUT_DIR, filename);
  
  const lines = records.map(r => JSON.stringify(r)).join('\n');
  fs.writeFileSync(filepath, lines + '\n', 'utf-8');
  
  console.log(`✓ 采集完成，共 ${records.length} 条记录`);
  console.log(`✓ 已保存到: ${filepath}`);
  
  // 统计数据质量
  const dqStats = {
    可比: records.filter(r => r.dqStatus === '可比').length,
    不可比: records.filter(r => r.dqStatus === '不可比').length,
    待人工标注: records.filter(r => r.dqStatus === '待人工标注').length
  };
  console.log(`✓ 数据质量统计:`, dqStats);
}

/**
 * 主函数
 */
async function main() {
  const args = process.argv.slice(2);
  const channelArg = args.find(a => a.startsWith('--channel='));
  const cityArg = args.find(a => a.startsWith('--city='));
  
  if (!channelArg || !cityArg) {
    console.error('用法: node collector.mjs --channel=<渠道名> --city=<城市名>');
    console.error('示例: node collector.mjs --channel=1688 --city=杭州');
    process.exit(1);
  }
  
  const channel = channelArg.split('=')[1];
  const city = cityArg.split('=')[1];
  
  let records = [];
  
  if (channel === '1688') {
    records = await collect1688(city);
  } else if (channel === '京东') {
    records = await collectJD(city);
  } else {
    console.error(`不支持的渠道: ${channel}`);
    process.exit(1);
  }
  
  if (records.length > 0) {
    saveToJsonl(records, channel, city);
  }
}

main().catch(console.error);
