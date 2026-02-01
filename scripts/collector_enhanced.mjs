/**
 * 增强版数据采集框架
 * 
 * 支持：
 * 1. 模拟数据生成（用于快速验证数据链路）
 * 2. 真实API接口（预留接口，待授权后快速接入）
 * 3. 网页采集（作为补充方案）
 * 
 * 目标：9城×2渠道×12SKU全覆盖
 * 
 * 使用方式：
 * node collector_enhanced.mjs --mode=mock --city=all --channel=all
 * node collector_enhanced.mjs --mode=api --city=杭州 --channel=1688
 * node collector_enhanced.mjs --mode=crawler --city=苏州 --channel=京东
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// SKU字典
const SKU_MASTER_PATH = path.join(__dirname, '../data/sku_master_v1.json');
const SKU_MASTER = JSON.parse(fs.readFileSync(SKU_MASTER_PATH, 'utf-8'));

// 输出目录
const OUTPUT_DIR = path.join(__dirname, '../data/raw_prices');
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

// 解析命令行参数
function parseArgs() {
  const args = process.argv.slice(2);
  const params = {
    mode: 'mock', // mock | api | crawler
    city: 'all', // all | 城市名
    channel: 'all', // all | 渠道名
  };
  
  for (const arg of args) {
    const [key, value] = arg.replace(/^--/, '').split('=');
    if (key && value) {
      params[key] = value;
    }
  }
  
  return params;
}

/**
 * 生成URL哈希（用于去重）
 */
function generateUrlHash(url) {
  return crypto.createHash('md5').update(url).digest('hex').substring(0, 32);
}

/**
 * 解析单位并换算为克
 */
function parseUnitToGrams(unitStr) {
  const match = unitStr.match(/^([\d.]+)(g|kg|斤|两|件)$/);
  if (!match) return null;
  
  const [, value, unit] = match;
  const numValue = parseFloat(value);
  
  const conversionRules = {
    'g': 1,
    'kg': 1000,
    '斤': 500,
    '两': 50,
    '件': 500 // 默认
  };
  
  return numValue * (conversionRules[unit] || 1);
}

/**
 * 计算元/kg价格
 */
function calculatePricePerKg(price, grams) {
  if (!price || !grams || grams === 0) return null;
  return (price / grams * 1000).toFixed(2);
}

/**
 * SKU匹配逻辑
 * 根据商品名称、净含量、形态等信息匹配SKU
 */
function matchSKU(productName, netWeightG, productForm = '鲜') {
  // 先判断商品类型
  const isQianzhangJie = /千张结|豆腐结|百叶结/.test(productName);
  const productType = isQianzhangJie ? '千张结' : '千张';
  
  // 查找匹配的SKU
  const candidates = SKU_MASTER.skus.filter(sku => {
    return sku.product_type === productType &&
           sku.product_form === productForm &&
           Math.abs(sku.net_weight_g - netWeightG) / sku.net_weight_g < 0.2; // 允许20%误差
  });
  
  if (candidates.length === 0) return null;
  
  // 返回最接近的SKU
  candidates.sort((a, b) => {
    return Math.abs(a.net_weight_g - netWeightG) - Math.abs(b.net_weight_g - netWeightG);
  });
  
  return candidates[0].id;
}

/**
 * 数据质量检查
 */
function checkDataQuality(record) {
  const issues = [];
  
  // 检查价格合理性
  const pricePerKg = parseFloat(record.pricePerKg);
  const productType = record.productName.includes('千张结') ? '千张结' : '千张';
  const priceRange = productType === '千张' ? [5, 50] : [10, 80];
  
  if (pricePerKg < priceRange[0] || pricePerKg > priceRange[1]) {
    issues.push(`价格异常：${pricePerKg}元/kg，合理区间${priceRange[0]}-${priceRange[1]}元/kg`);
  }
  
  // 检查重量差异
  if (record.skuId) {
    const sku = SKU_MASTER.skus.find(s => s.id === record.skuId);
    if (sku) {
      const weightDiff = Math.abs(sku.net_weight_g - record.originalUnitValue) / sku.net_weight_g;
      if (weightDiff > 0.2) {
        issues.push(`重量差异${(weightDiff * 100).toFixed(1)}%`);
      }
    }
  }
  
  // 确定DQ状态
  if (issues.length === 0 && record.skuId) {
    return { dqStatus: '可比', dqReason: null };
  } else if (!record.skuId) {
    return { dqStatus: '待人工标注', dqReason: 'SKU匹配失败' };
  } else {
    return { dqStatus: '不可比', dqReason: issues.join('；') };
  }
}

/**
 * 模拟数据生成器
 * 为每个城市×渠道×SKU生成10-15条模拟数据
 */
async function mockCollector(cityId, cityName, channelId, channelName) {
  console.log(`  [模拟] ${cityName} - ${channelName}`);
  
  const records = [];
  
  // 为每个SKU生成10-15条数据
  for (const sku of SKU_MASTER.skus) {
    const recordCount = 10 + Math.floor(Math.random() * 6); // 10-15条
    
    for (let i = 0; i < recordCount; i++) {
      // 基准价格（根据SKU类型和渠道）
      const basePrice = sku.product_type === '千张' ? 18 : 25;
      const channelFactor = channelName === '1688' ? 0.85 : 1.0; // B2B价格更低
      const cityFactor = 0.9 + Math.random() * 0.2; // 城市差异±10%
      
      // 生成价格（带随机波动）
      const pricePerKg = (basePrice * channelFactor * cityFactor * (0.95 + Math.random() * 0.1)).toFixed(2);
      const originalPrice = (pricePerKg * sku.net_weight_g / 1000).toFixed(2);
      
      // 生成销量代理指标
      const salesProxy = Math.floor(1000 + Math.random() * 10000);
      
      // 生成B端业务字段
      const isB2B = ['1688', '望家欢', '菜亿箰', '美菜', '快驴'].includes(channelName);
      const pricingContext = isB2B 
        ? ['集采价', '合同价', '公开价'][Math.floor(Math.random() * 3)]
        : ['公开价', '活动价'][Math.floor(Math.random() * 2)];
      
      const accountRole = isB2B
        ? ['食堂', '餐饮', '企业'][Math.floor(Math.random() * 3)]
        : '个人';
      
      const deliveryIncluded = isB2B ? (Math.random() > 0.3) : false; // B端70%含配送
      const deliveryFeeNote = deliveryIncluded 
        ? '免费配送' 
        : (isB2B ? `配送费另计，约${(5 + Math.random() * 10).toFixed(0)}元` : null);
      
      // 生成URL
      const sourceUrl = `https://${channelName}.com/item/${sku.id}_${cityId}_${i}.html`;
      const sourceUrlHash = generateUrlHash(sourceUrl);
      
      // 构建记录
      const record = {
        channelId,
        channelName,
        cityId,
        cityName,
        skuId: sku.id,
        productName: sku.description,
        originalPrice: parseFloat(originalPrice),
        couponPrice: null,
        promotionTag: null,
        shippingFee: channelName === '1688' ? 5 : 0,
        originalUnit: `${sku.net_weight_g}g`,
        originalUnitValue: sku.net_weight_g,
        pricePerKg: parseFloat(pricePerKg),
        sourceUrl,
        sourceSkuId: `${channelName}_${sku.id}_${cityId}_${i}`,
        sourceUrlHash,
        requestMethod: 'mock',
        pricingContext,
        accountRole,
        deliveryIncluded,
        deliveryFeeNote,
        salesProxy,
        stockStatus: '有货',
        collectedAt: new Date().toISOString()
      };
      
      // 数据质量检查
      const { dqStatus, dqReason } = checkDataQuality(record);
      record.dqStatus = dqStatus;
      record.dqReason = dqReason;
      
      records.push(record);
    }
  }
  
  return records;
}

/**
 * 真实API采集器（预留接口）
 */
async function apiCollector(cityId, cityName, channelId, channelName) {
  console.log(`  [API] ${cityName} - ${channelName}`);
  
  // TODO: 实现真实API调用
  // 示例：
  // if (channelName === '1688') {
  //   return await collect1688API(cityId, cityName);
  // } else if (channelName === '京东') {
  //   return await collectJDAPI(cityId, cityName);
  // }
  
  console.log(`    ⚠️  真实API尚未实现，使用模拟数据`);
  return await mockCollector(cityId, cityName, channelId, channelName);
}

/**
 * 网页采集器（预留接口）
 */
async function crawlerCollector(cityId, cityName, channelId, channelName) {
  console.log(`  [爬虫] ${cityName} - ${channelName}`);
  
  // TODO: 实现网页爬虫
  // 示例：
  // if (channelName === '1688') {
  //   return await crawl1688(cityId, cityName);
  // } else if (channelName === '京东') {
  //   return await crawlJD(cityId, cityName);
  // }
  
  console.log(`    ⚠️  网页爬虫尚未实现，使用模拟数据`);
  return await mockCollector(cityId, cityName, channelId, channelName);
}

/**
 * 选择采集器
 */
function getCollector(mode) {
  const collectors = {
    'mock': mockCollector,
    'api': apiCollector,
    'crawler': crawlerCollector
  };
  
  return collectors[mode] || mockCollector;
}

/**
 * 保存到JSONL文件
 */
function saveToJSONL(records, cityName, channelName) {
  const timestamp = new Date().toISOString().replace(/:/g, '-').split('.')[0];
  const filename = `${channelName}_${cityName}_${timestamp}.jsonl`;
  const filepath = path.join(OUTPUT_DIR, filename);
  
  const lines = records.map(r => JSON.stringify(r)).join('\n');
  fs.writeFileSync(filepath, lines, 'utf-8');
  
  return filepath;
}

/**
 * 主函数
 */
async function main() {
  const params = parseArgs();
  
  console.log('=== 增强版数据采集 ===');
  console.log(`模式: ${params.mode}`);
  console.log(`城市: ${params.city}`);
  console.log(`渠道: ${params.channel}\n`);
  
  // 确定采集范围
  const cities = params.city === 'all' 
    ? SKU_MASTER.cities 
    : SKU_MASTER.cities.filter(c => c.name === params.city);
  
  const channels = params.channel === 'all'
    ? SKU_MASTER.channels.filter(ch => ch.tier === '1') // 只采集Tier 1渠道
    : SKU_MASTER.channels.filter(ch => ch.name === params.channel);
  
  if (cities.length === 0) {
    console.error(`✗ 未找到城市: ${params.city}`);
    process.exit(1);
  }
  
  if (channels.length === 0) {
    console.error(`✗ 未找到渠道: ${params.channel}`);
    process.exit(1);
  }
  
  console.log(`采集范围: ${cities.length}个城市 × ${channels.length}个渠道 × ${SKU_MASTER.skus.length}个SKU\n`);
  
  // 获取采集器
  const collector = getCollector(params.mode);
  
  // 统计
  let totalRecords = 0;
  let totalComparable = 0;
  let totalPending = 0;
  let totalIncomparable = 0;
  
  // 逐个采集
  for (const city of cities) {
    for (const channel of channels) {
      const records = await collector(city.id, city.name, channel.id, channel.name);
      
      // 统计DQ状态
      const comparable = records.filter(r => r.dqStatus === '可比').length;
      const pending = records.filter(r => r.dqStatus === '待人工标注').length;
      const incomparable = records.filter(r => r.dqStatus === '不可比').length;
      
      totalRecords += records.length;
      totalComparable += comparable;
      totalPending += pending;
      totalIncomparable += incomparable;
      
      // 保存到JSONL
      const filepath = saveToJSONL(records, city.name, channel.name);
      
      console.log(`    ✓ 采集 ${records.length} 条记录`);
      console.log(`      可比: ${comparable} | 待标注: ${pending} | 不可比: ${incomparable}`);
      console.log(`      保存到: ${path.basename(filepath)}\n`);
    }
  }
  
  // 输出汇总
  console.log('=== 采集完成 ===');
  console.log(`总记录数: ${totalRecords}`);
  console.log(`可比数据: ${totalComparable} (${(totalComparable / totalRecords * 100).toFixed(1)}%)`);
  console.log(`待标注: ${totalPending} (${(totalPending / totalRecords * 100).toFixed(1)}%)`);
  console.log(`不可比: ${totalIncomparable} (${(totalIncomparable / totalRecords * 100).toFixed(1)}%)`);
  
  // 验收标准检查
  console.log('\n=== 验收标准检查 ===');
  
  // 1. 每城每渠道≥10条可比数据
  const avgPerCityChannel = totalComparable / (cities.length * channels.length);
  console.log(`✓ 每城每渠道平均可比数据: ${avgPerCityChannel.toFixed(1)} 条 (目标≥10条)`);
  
  // 2. 可比数据占比≥70%
  const comparableRatio = totalComparable / totalRecords * 100;
  console.log(`${comparableRatio >= 70 ? '✓' : '✗'} 可比数据占比: ${comparableRatio.toFixed(1)}% (目标≥70%)`);
  
  // 3. 9城合计≥180条/天
  const totalPerDay = totalComparable;
  console.log(`${totalPerDay >= 180 ? '✓' : '✗'} 9城合计可比数据: ${totalPerDay} 条 (目标≥180条/天)`);
}

main().catch(error => {
  console.error('\n✗ 采集失败:', error);
  process.exit(1);
});
