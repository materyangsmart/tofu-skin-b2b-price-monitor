#!/usr/bin/env node
/**
 * 连续采集调度脚本
 * 
 * 功能：
 * 1. 每天9:00和16:00自动运行数据采集
 * 2. 记录采集日志（成功/失败记录数、耗时、错误信息）
 * 3. 监控数据缺失率
 * 4. 生成每日采集报告
 * 
 * 使用方式：
 * - 手动运行：node scripts/scheduled_collection.mjs
 * - 定时任务：使用node-schedule在9:00和16:00自动触发
 */

import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 数据库连接
async function getConnection() {
  return await mysql.createConnection(process.env.DATABASE_URL);
}

// 运行采集脚本
async function runCollection() {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    console.log(`[${new Date().toISOString()}] 开始运行数据采集...`);
    
    const child = spawn('node', ['scripts/collect-prices.ts'], {
      cwd: path.join(__dirname, '..'),
      stdio: 'inherit',
      env: process.env
    });
    
    child.on('close', (code) => {
      const duration = ((Date.now() - startTime) / 1000).toFixed(2);
      if (code === 0) {
        console.log(`[${new Date().toISOString()}] 采集完成，耗时${duration}秒`);
        resolve({ success: true, duration, exitCode: code });
      } else {
        console.error(`[${new Date().toISOString()}] 采集失败，退出码${code}`);
        reject({ success: false, duration, exitCode: code });
      }
    });
    
    child.on('error', (err) => {
      console.error(`[${new Date().toISOString()}] 采集进程错误:`, err);
      reject({ success: false, error: err.message });
    });
  });
}

// 统计采集结果
async function getCollectionStats(conn, since) {
  const [rows] = await conn.query(`
    SELECT 
      COUNT(*) as total,
      COUNT(DISTINCT cityId) as cities,
      COUNT(DISTINCT channelId) as channels,
      COUNT(DISTINCT skuId) as skus,
      SUM(CASE WHEN dqStatus = '可比' THEN 1 ELSE 0 END) as comparable,
      SUM(CASE WHEN dqStatus = '待人工标注' THEN 1 ELSE 0 END) as pending
    FROM priceRecords
    WHERE collectedAt >= ?
  `, [since]);
  
  return rows[0];
}

// 计算数据缺失率
async function calculateGapRate(conn, expectedRecords) {
  // 期望记录数：9城 × 2渠道 × 12SKU = 216条/次
  const [rows] = await conn.query(`
    SELECT COUNT(*) as actual
    FROM priceRecords
    WHERE collectedAt >= DATE_SUB(NOW(), INTERVAL 1 HOUR)
  `);
  
  const actual = rows[0].actual;
  const gapRate = ((expectedRecords - actual) / expectedRecords * 100).toFixed(2);
  
  return {
    expected: expectedRecords,
    actual,
    gap: expectedRecords - actual,
    gapRate: parseFloat(gapRate)
  };
}

// 生成采集日志
async function logCollection(result, stats, gapInfo) {
  const logDir = path.join(__dirname, '../logs');
  await fs.mkdir(logDir, { recursive: true });
  
  const logFile = path.join(logDir, `collection_${new Date().toISOString().split('T')[0]}.jsonl`);
  
  const logEntry = {
    timestamp: new Date().toISOString(),
    success: result.success,
    duration: result.duration,
    stats,
    gapInfo,
    exitCode: result.exitCode,
    error: result.error
  };
  
  await fs.appendFile(logFile, JSON.stringify(logEntry) + '\n', 'utf-8');
  
  return logEntry;
}

// 生成每日采集报告
async function generateDailyReport(conn, date) {
  const reportDir = path.join(__dirname, '../docs/collection_reports');
  await fs.mkdir(reportDir, { recursive: true });
  
  // 读取当日所有采集日志
  const logFile = path.join(__dirname, `../logs/collection_${date}.jsonl`);
  let logs = [];
  
  try {
    const content = await fs.readFile(logFile, 'utf-8');
    logs = content.trim().split('\n').map(line => JSON.parse(line));
  } catch (err) {
    console.log(`[${new Date().toISOString()}] 未找到${date}的采集日志`);
    return null;
  }
  
  // 统计当日采集情况
  const totalRuns = logs.length;
  const successRuns = logs.filter(log => log.success).length;
  const avgDuration = (logs.reduce((sum, log) => sum + parseFloat(log.duration || 0), 0) / totalRuns).toFixed(2);
  const avgGapRate = (logs.reduce((sum, log) => sum + (log.gapInfo?.gapRate || 0), 0) / totalRuns).toFixed(2);
  
  // 查询当日总记录数
  const [rows] = await conn.query(`
    SELECT COUNT(*) as total
    FROM priceRecords
    WHERE DATE(collectedAt) = ?
  `, [date]);
  
  const totalRecords = rows[0].total;
  
  // 生成Markdown报告
  let md = `# 采集日报 - ${date}\n\n`;
  md += `**生成时间**: ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}\n\n`;
  md += `---\n\n`;
  
  md += `## 一、统计摘要\n\n`;
  md += `| 指标 | 数值 |\n`;
  md += `|------|------|\n`;
  md += `| 采集次数 | ${totalRuns}次 |\n`;
  md += `| 成功次数 | ${successRuns}次 (${(successRuns/totalRuns*100).toFixed(2)}%) |\n`;
  md += `| 平均耗时 | ${avgDuration}秒 |\n`;
  md += `| 平均缺失率 | ${avgGapRate}% |\n`;
  md += `| 当日总记录数 | ${totalRecords}条 |\n\n`;
  
  md += `## 二、采集详情\n\n`;
  
  logs.forEach((log, index) => {
    const time = new Date(log.timestamp).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai' });
    md += `### 第${index + 1}次采集 (${time})\n\n`;
    md += `- **状态**: ${log.success ? '✅ 成功' : '❌ 失败'}\n`;
    md += `- **耗时**: ${log.duration}秒\n`;
    
    if (log.stats) {
      md += `- **采集记录**: ${log.stats.total}条\n`;
      md += `- **可比数据**: ${log.stats.comparable}条 (${(log.stats.comparable/log.stats.total*100).toFixed(2)}%)\n`;
      md += `- **覆盖城市**: ${log.stats.cities}个\n`;
      md += `- **覆盖渠道**: ${log.stats.channels}个\n`;
      md += `- **覆盖SKU**: ${log.stats.skus}个\n`;
    }
    
    if (log.gapInfo) {
      md += `- **数据缺失**: ${log.gapInfo.gap}条 (缺失率${log.gapInfo.gapRate}%)\n`;
    }
    
    if (log.error) {
      md += `- **错误信息**: ${log.error}\n`;
    }
    
    md += `\n`;
  });
  
  md += `## 三、质量评估\n\n`;
  
  if (avgGapRate < 5) {
    md += `✅ **数据质量优秀**\n\n`;
    md += `- 平均缺失率${avgGapRate}% < 5%（目标阈值）\n`;
    md += `- 数据覆盖稳定，可用于决策\n\n`;
  } else {
    md += `⚠️ **数据质量需改进**\n\n`;
    md += `- 平均缺失率${avgGapRate}% ≥ 5%（目标阈值）\n`;
    md += `- 建议检查采集脚本或数据源稳定性\n\n`;
  }
  
  md += `---\n\n`;
  md += `**报告结束**\n`;
  
  const reportPath = path.join(reportDir, `daily_${date}.md`);
  await fs.writeFile(reportPath, md, 'utf-8');
  
  console.log(`[${new Date().toISOString()}] 每日报告已生成: ${reportPath}`);
  
  return reportPath;
}

// 主函数
async function main() {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`定时采集任务开始 - ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`);
  console.log(`${'='.repeat(60)}\n`);
  
  const conn = await getConnection();
  
  try {
    // 1. 运行采集脚本
    const beforeTime = new Date();
    let result;
    
    try {
      result = await runCollection();
    } catch (err) {
      result = err;
    }
    
    // 2. 统计采集结果
    const stats = await getCollectionStats(conn, beforeTime);
    console.log(`\n📊 采集统计:`);
    console.log(`   - 总记录数: ${stats.total}条`);
    console.log(`   - 可比数据: ${stats.comparable}条 (${(stats.comparable/stats.total*100).toFixed(2)}%)`);
    console.log(`   - 覆盖城市: ${stats.cities}个`);
    console.log(`   - 覆盖渠道: ${stats.channels}个`);
    console.log(`   - 覆盖SKU: ${stats.skus}个\n`);
    
    // 3. 计算数据缺失率
    const expectedRecords = 9 * 2 * 12; // 9城 × 2渠道 × 12SKU = 216条
    const gapInfo = await calculateGapRate(conn, expectedRecords);
    console.log(`📉 数据缺失:`);
    console.log(`   - 期望记录: ${gapInfo.expected}条`);
    console.log(`   - 实际记录: ${gapInfo.actual}条`);
    console.log(`   - 缺失记录: ${gapInfo.gap}条`);
    console.log(`   - 缺失率: ${gapInfo.gapRate}%\n`);
    
    // 4. 记录采集日志
    const logEntry = await logCollection(result, stats, gapInfo);
    console.log(`📝 采集日志已记录\n`);
    
    // 5. 生成每日报告（仅在23:00后生成）
    const hour = new Date().getHours();
    if (hour >= 23 || hour < 1) {
      const date = new Date().toISOString().split('T')[0];
      await generateDailyReport(conn, date);
    }
    
    console.log(`${'='.repeat(60)}`);
    console.log(`定时采集任务完成 - ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`);
    console.log(`${'='.repeat(60)}\n`);
    
  } finally {
    await conn.end();
  }
}

main().catch(console.error);
