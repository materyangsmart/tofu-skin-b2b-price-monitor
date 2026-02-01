/**
 * 批量采集脚本 - 覆盖所有城市和Tier1渠道
 * 
 * 使用方式：
 * node batch_collect.mjs
 */

import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 加载SKU字典
const skuMaster = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/sku_master_v1.json'), 'utf-8')
);

// Tier 1 渠道
const tier1Channels = skuMaster.channels.filter(c => c.tier === '1');
const cities = skuMaster.cities;

console.log(`=== 批量采集任务 ===`);
console.log(`渠道数: ${tier1Channels.length} (${tier1Channels.map(c => c.name).join(', ')})`);
console.log(`城市数: ${cities.length} (${cities.map(c => c.name).join(', ')})`);
console.log(`总任务数: ${tier1Channels.length * cities.length}`);
console.log('');

/**
 * 执行单个采集任务
 */
function runCollector(channel, city) {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [
      path.join(__dirname, 'collector.mjs'),
      `--channel=${channel}`,
      `--city=${city}`
    ], {
      cwd: path.join(__dirname, '..'),
      stdio: 'inherit'
    });
    
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`采集失败: ${channel} - ${city}, 退出码: ${code}`));
      }
    });
    
    child.on('error', (err) => {
      reject(err);
    });
  });
}

/**
 * 主函数
 */
async function main() {
  const startTime = Date.now();
  let successCount = 0;
  let failCount = 0;
  
  for (const channel of tier1Channels) {
    for (const city of cities) {
      try {
        console.log(`\n[${successCount + failCount + 1}/${tier1Channels.length * cities.length}] 采集: ${channel.name} - ${city.name}`);
        await runCollector(channel.name, city.name);
        successCount++;
        
        // 避免请求过快，休息1秒
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (error) {
        console.error(`✗ 失败:`, error.message);
        failCount++;
      }
    }
  }
  
  const endTime = Date.now();
  const duration = ((endTime - startTime) / 1000).toFixed(2);
  
  console.log(`\n=== 批量采集完成 ===`);
  console.log(`总耗时: ${duration}秒`);
  console.log(`成功: ${successCount} 任务`);
  console.log(`失败: ${failCount} 任务`);
  console.log(`成功率: ${(successCount / (successCount + failCount) * 100).toFixed(1)}%`);
}

main().catch(console.error);
