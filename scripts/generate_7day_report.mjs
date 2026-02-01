#!/usr/bin/env node
/**
 * 7日连续采集汇总报告生成脚本
 * 
 * 功能：
 * 1. 汇总过去7天的采集日志
 * 2. 计算平均成功率、缺失率、可比数据率
 * 3. 生成数据覆盖趋势
 * 4. 评估是否通过验收标准（缺失率<5%）
 * 
 * 使用方式：
 * node scripts/generate_7day_report.mjs [startDate]
 * 
 * 示例：
 * node scripts/generate_7day_report.mjs 2026-02-01
 */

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

// 读取指定日期的采集日志
async function readDailyLogs(date) {
  const logFile = path.join(__dirname, `../logs/collection_${date}.jsonl`);
  
  try {
    const content = await fs.readFile(logFile, 'utf-8');
    return content.trim().split('\n').map(line => JSON.parse(line));
  } catch (err) {
    console.warn(`⚠️  未找到${date}的采集日志`);
    return [];
  }
}

// 获取过去7天的日期列表
function getLast7Days(startDate) {
  const dates = [];
  const start = startDate ? new Date(startDate) : new Date();
  
  for (let i = 6; i >= 0; i--) {
    const date = new Date(start);
    date.setDate(date.getDate() - i);
    dates.push(date.toISOString().split('T')[0]);
  }
  
  return dates;
}

// 汇总7日数据
async function aggregate7DayData(dates) {
  const allLogs = [];
  const dailyStats = [];
  
  for (const date of dates) {
    const logs = await readDailyLogs(date);
    allLogs.push(...logs);
    
    if (logs.length > 0) {
      const successCount = logs.filter(log => log.success).length;
      const avgGapRate = logs.reduce((sum, log) => sum + (log.gapInfo?.gapRate || 0), 0) / logs.length;
      const avgComparableRate = logs.reduce((sum, log) => {
        if (log.stats && log.stats.total > 0) {
          return sum + (log.stats.comparable / log.stats.total * 100);
        }
        return sum;
      }, 0) / logs.length;
      
      dailyStats.push({
        date,
        totalRuns: logs.length,
        successRuns: successCount,
        successRate: (successCount / logs.length * 100).toFixed(2),
        avgGapRate: avgGapRate.toFixed(2),
        avgComparableRate: avgComparableRate.toFixed(2)
      });
    } else {
      dailyStats.push({
        date,
        totalRuns: 0,
        successRuns: 0,
        successRate: '0.00',
        avgGapRate: 'N/A',
        avgComparableRate: 'N/A'
      });
    }
  }
  
  return { allLogs, dailyStats };
}

// 计算总体统计
function calculateOverallStats(allLogs, dailyStats) {
  const totalRuns = allLogs.length;
  const successRuns = allLogs.filter(log => log.success).length;
  const successRate = totalRuns > 0 ? (successRuns / totalRuns * 100).toFixed(2) : '0.00';
  
  const logsWithGap = allLogs.filter(log => log.gapInfo);
  const avgGapRate = logsWithGap.length > 0
    ? (logsWithGap.reduce((sum, log) => sum + log.gapInfo.gapRate, 0) / logsWithGap.length).toFixed(2)
    : 'N/A';
  
  const logsWithStats = allLogs.filter(log => log.stats && log.stats.total > 0);
  const avgComparableRate = logsWithStats.length > 0
    ? (logsWithStats.reduce((sum, log) => sum + (log.stats.comparable / log.stats.total * 100), 0) / logsWithStats.length).toFixed(2)
    : 'N/A';
  
  const avgDuration = totalRuns > 0
    ? (allLogs.reduce((sum, log) => sum + parseFloat(log.duration || 0), 0) / totalRuns).toFixed(2)
    : '0.00';
  
  // 检测异常事件
  const anomalies = [];
  
  // 连续失败检测
  for (let i = 0; i < allLogs.length - 1; i++) {
    if (!allLogs[i].success && !allLogs[i + 1].success) {
      anomalies.push({
        type: '连续采集失败',
        time: allLogs[i].timestamp,
        description: `连续2次采集失败（${new Date(allLogs[i].timestamp).toLocaleString('zh-CN')} 和 ${new Date(allLogs[i + 1].timestamp).toLocaleString('zh-CN')}）`
      });
    }
  }
  
  // 高缺失率检测
  allLogs.forEach(log => {
    if (log.gapInfo && log.gapInfo.gapRate > 10) {
      anomalies.push({
        type: '高数据缺失率',
        time: log.timestamp,
        description: `缺失率${log.gapInfo.gapRate}% > 10%（${new Date(log.timestamp).toLocaleString('zh-CN')}）`
      });
    }
  });
  
  return {
    totalRuns,
    successRuns,
    successRate,
    avgGapRate,
    avgComparableRate,
    avgDuration,
    anomalies
  };
}

// 评估验收结果
function evaluateValidation(overallStats, dailyStats) {
  const criteria = {
    minRuns: { threshold: 13, actual: overallStats.totalRuns, passed: overallStats.totalRuns >= 13 },
    avgGapRate: { threshold: 5, actual: parseFloat(overallStats.avgGapRate), passed: parseFloat(overallStats.avgGapRate) < 5 },
    avgComparableRate: { threshold: 70, actual: parseFloat(overallStats.avgComparableRate), passed: parseFloat(overallStats.avgComparableRate) >= 70 },
    noConsecutiveFailures: { threshold: 0, actual: overallStats.anomalies.filter(a => a.type === '连续采集失败').length, passed: overallStats.anomalies.filter(a => a.type === '连续采集失败').length === 0 },
    noHighGapRate: { threshold: 0, actual: overallStats.anomalies.filter(a => a.type === '高数据缺失率').length, passed: overallStats.anomalies.filter(a => a.type === '高数据缺失率').length === 0 }
  };
  
  const allPassed = Object.values(criteria).every(c => c.passed);
  
  return { criteria, allPassed };
}

// 生成Markdown报告
function generateMarkdownReport(dates, dailyStats, overallStats, validation) {
  let md = `# 7日连续采集汇总报告\n\n`;
  md += `**报告周期**: ${dates[0]} ~ ${dates[dates.length - 1]}\n`;
  md += `**生成时间**: ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}\n`;
  md += `**验收结论**: ${validation.allPassed ? '✅ **通过验收**' : '❌ **未通过验收**'}\n\n`;
  md += `---\n\n`;
  
  // 一、总体统计
  md += `## 一、总体统计\n\n`;
  md += `| 指标 | 数值 | 目标值 | 状态 |\n`;
  md += `|------|------|--------|------|\n`;
  md += `| 总采集次数 | ${overallStats.totalRuns}次 | ≥13次 | ${validation.criteria.minRuns.passed ? '✅' : '❌'} |\n`;
  md += `| 成功次数 | ${overallStats.successRuns}次 (${overallStats.successRate}%) | ≥95% | ${parseFloat(overallStats.successRate) >= 95 ? '✅' : '⚠️'} |\n`;
  md += `| 平均耗时 | ${overallStats.avgDuration}秒 | <60秒 | ${parseFloat(overallStats.avgDuration) < 60 ? '✅' : '⚠️'} |\n`;
  md += `| 平均缺失率 | ${overallStats.avgGapRate}% | <5% | ${validation.criteria.avgGapRate.passed ? '✅' : '❌'} |\n`;
  md += `| 平均可比数据率 | ${overallStats.avgComparableRate}% | ≥70% | ${validation.criteria.avgComparableRate.passed ? '✅' : '❌'} |\n\n`;
  
  // 二、每日统计
  md += `## 二、每日统计\n\n`;
  md += `| 日期 | 采集次数 | 成功次数 | 成功率 | 平均缺失率 | 平均可比率 |\n`;
  md += `|------|---------|---------|--------|-----------|----------|\n`;
  
  dailyStats.forEach(day => {
    md += `| ${day.date} | ${day.totalRuns}次 | ${day.successRuns}次 | ${day.successRate}% | ${day.avgGapRate}% | ${day.avgComparableRate}% |\n`;
  });
  md += `\n`;
  
  // 三、异常事件
  md += `## 三、异常事件\n\n`;
  
  if (overallStats.anomalies.length === 0) {
    md += `✅ **无异常事件**\n\n`;
    md += `7日内所有采集任务运行正常，无连续失败或高缺失率情况。\n\n`;
  } else {
    md += `⚠️ **检测到${overallStats.anomalies.length}个异常事件**\n\n`;
    
    overallStats.anomalies.forEach((anomaly, index) => {
      md += `### 异常${index + 1}: ${anomaly.type}\n\n`;
      md += `- **时间**: ${new Date(anomaly.time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}\n`;
      md += `- **描述**: ${anomaly.description}\n\n`;
    });
  }
  
  // 四、验收评估
  md += `## 四、验收评估\n\n`;
  
  md += `### 验收标准\n\n`;
  md += `| 标准 | 要求 | 实际 | 结果 |\n`;
  md += `|------|------|------|------|\n`;
  md += `| 最少采集次数 | ≥13次 | ${validation.criteria.minRuns.actual}次 | ${validation.criteria.minRuns.passed ? '✅ 通过' : '❌ 未通过'} |\n`;
  md += `| 平均缺失率 | <5% | ${validation.criteria.avgGapRate.actual.toFixed(2)}% | ${validation.criteria.avgGapRate.passed ? '✅ 通过' : '❌ 未通过'} |\n`;
  md += `| 平均可比数据率 | ≥70% | ${validation.criteria.avgComparableRate.actual.toFixed(2)}% | ${validation.criteria.avgComparableRate.passed ? '✅ 通过' : '❌ 未通过'} |\n`;
  md += `| 无连续失败 | 0次 | ${validation.criteria.noConsecutiveFailures.actual}次 | ${validation.criteria.noConsecutiveFailures.passed ? '✅ 通过' : '❌ 未通过'} |\n`;
  md += `| 无高缺失率 | 0次 | ${validation.criteria.noHighGapRate.actual}次 | ${validation.criteria.noHighGapRate.passed ? '✅ 通过' : '❌ 未通过'} |\n\n`;
  
  if (validation.allPassed) {
    md += `### ✅ **验收通过**\n\n`;
    md += `**结论**: 系统在7日内稳定运行，数据采集质量达标，满足所有验收标准。\n\n`;
    md += `**关键成果**:\n`;
    md += `- 采集成功率${overallStats.successRate}%\n`;
    md += `- 平均缺失率${overallStats.avgGapRate}% < 5%（目标阈值）\n`;
    md += `- 平均可比数据率${overallStats.avgComparableRate}% ≥ 70%（目标阈值）\n`;
    md += `- 无连续采集失败事件\n`;
    md += `- 系统具备生产环境运行能力\n\n`;
  } else {
    md += `### ❌ **验收未通过**\n\n`;
    md += `**未通过原因**:\n`;
    
    if (!validation.criteria.minRuns.passed) {
      md += `- 采集次数不足：实际${validation.criteria.minRuns.actual}次 < 13次（目标）\n`;
    }
    if (!validation.criteria.avgGapRate.passed) {
      md += `- 平均缺失率过高：实际${validation.criteria.avgGapRate.actual.toFixed(2)}% ≥ 5%（目标）\n`;
    }
    if (!validation.criteria.avgComparableRate.passed) {
      md += `- 可比数据率过低：实际${validation.criteria.avgComparableRate.actual.toFixed(2)}% < 70%（目标）\n`;
    }
    if (!validation.criteria.noConsecutiveFailures.passed) {
      md += `- 存在连续采集失败：${validation.criteria.noConsecutiveFailures.actual}次\n`;
    }
    if (!validation.criteria.noHighGapRate.passed) {
      md += `- 存在高缺失率事件：${validation.criteria.noHighGapRate.actual}次\n`;
    }
    
    md += `\n**改进建议**:\n`;
    md += `- 检查采集脚本稳定性\n`;
    md += `- 检查数据源可用性\n`;
    md += `- 检查网络连接稳定性\n`;
    md += `- 增加重试机制\n`;
    md += `- 优化错误处理逻辑\n\n`;
  }
  
  // 五、下一步行动
  md += `## 五、下一步行动\n\n`;
  
  if (validation.allPassed) {
    md += `### Checkpoint 2 已完成，进入 Checkpoint 3\n\n`;
    md += `**Checkpoint 3: 动销代理指标说明**\n`;
    md += `- 文档化各平台动销代理字段（1688、京东、拼多多等）\n`;
    md += `- 说明缺失值处理逻辑\n`;
    md += `- 说明归一化方法（min-max scaling）\n`;
    md += `- 更新区域评分模型注释\n`;
    md += `- 生成SALES_PROXY_METHODOLOGY.md文档\n\n`;
  } else {
    md += `### 继续优化采集系统\n\n`;
    md += `1. 分析未通过原因\n`;
    md += `2. 修复采集脚本bug\n`;
    md += `3. 优化数据源接入\n`;
    md += `4. 重新启动7日验证\n\n`;
  }
  
  md += `---\n\n`;
  md += `**报告结束**\n`;
  
  return md;
}

// 主函数
async function main() {
  const startDate = process.argv[2]; // 可选：指定起始日期
  
  console.log('📊 开始生成7日连续采集汇总报告...\n');
  
  // 1. 获取过去7天的日期
  const dates = getLast7Days(startDate);
  console.log(`📅 报告周期: ${dates[0]} ~ ${dates[dates.length - 1]}\n`);
  
  // 2. 汇总7日数据
  console.log('1️⃣ 读取采集日志...');
  const { allLogs, dailyStats } = await aggregate7DayData(dates);
  console.log(`   ✅ 共读取 ${allLogs.length} 条采集记录\n`);
  
  // 3. 计算总体统计
  console.log('2️⃣ 计算统计指标...');
  const overallStats = calculateOverallStats(allLogs, dailyStats);
  console.log(`   ✅ 总采集次数: ${overallStats.totalRuns}次`);
  console.log(`   ✅ 成功次数: ${overallStats.successRuns}次 (${overallStats.successRate}%)`);
  console.log(`   ✅ 平均缺失率: ${overallStats.avgGapRate}%`);
  console.log(`   ✅ 异常事件: ${overallStats.anomalies.length}个\n`);
  
  // 4. 评估验收结果
  console.log('3️⃣ 评估验收结果...');
  const validation = evaluateValidation(overallStats, dailyStats);
  console.log(`   ${validation.allPassed ? '✅ 通过验收' : '❌ 未通过验收'}\n`);
  
  // 5. 生成报告
  console.log('4️⃣ 生成Markdown报告...');
  const markdown = generateMarkdownReport(dates, dailyStats, overallStats, validation);
  
  const reportPath = path.join(__dirname, '../docs/CONTINUOUS_COLLECTION_7DAY_REPORT.md');
  await fs.writeFile(reportPath, markdown, 'utf-8');
  console.log(`   ✅ 报告已生成: ${reportPath}\n`);
  
  // 6. 输出摘要
  console.log('📋 报告摘要:');
  console.log(`   - 报告周期: ${dates[0]} ~ ${dates[dates.length - 1]}`);
  console.log(`   - 总采集次数: ${overallStats.totalRuns}次`);
  console.log(`   - 平均缺失率: ${overallStats.avgGapRate}%`);
  console.log(`   - 验收结论: ${validation.allPassed ? '✅ 通过' : '❌ 未通过'}\n`);
  
  console.log('✅ 7日连续采集汇总报告生成完成！');
}

main().catch(console.error);
