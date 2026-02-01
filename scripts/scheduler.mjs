#!/usr/bin/env node
/**
 * 定时任务调度器
 * 
 * 功能：
 * 1. 每天9:00和16:00自动触发数据采集
 * 2. 持续运行，监控任务执行状态
 * 3. 记录调度日志
 * 
 * 使用方式：
 * - 启动：node scripts/scheduler.mjs
 * - 后台运行：nohup node scripts/scheduler.mjs > logs/scheduler.log 2>&1 &
 * - 停止：kill $(cat logs/scheduler.pid)
 */

import schedule from 'node-schedule';
import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 记录PID
async function savePid() {
  const logDir = path.join(__dirname, '../logs');
  await fs.mkdir(logDir, { recursive: true });
  await fs.writeFile(path.join(logDir, 'scheduler.pid'), process.pid.toString(), 'utf-8');
}

// 运行采集任务
async function runScheduledCollection() {
  return new Promise((resolve, reject) => {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`[${new Date().toISOString()}] 触发定时采集任务`);
    console.log(`${'='.repeat(60)}\n`);
    
    const child = spawn('node', ['scripts/scheduled_collection.mjs'], {
      cwd: path.join(__dirname, '..'),
      stdio: 'inherit',
      env: process.env
    });
    
    child.on('close', (code) => {
      if (code === 0) {
        console.log(`\n[${new Date().toISOString()}] 定时采集任务完成\n`);
        resolve();
      } else {
        console.error(`\n[${new Date().toISOString()}] 定时采集任务失败，退出码${code}\n`);
        reject(new Error(`Exit code ${code}`));
      }
    });
    
    child.on('error', (err) => {
      console.error(`\n[${new Date().toISOString()}] 定时采集任务错误:`, err, '\n');
      reject(err);
    });
  });
}

// 主函数
async function main() {
  console.log(`\n${'*'.repeat(60)}`);
  console.log(`定时任务调度器启动`);
  console.log(`当前时间: ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`);
  console.log(`PID: ${process.pid}`);
  console.log(`${'*'.repeat(60)}\n`);
  
  // 保存PID
  await savePid();
  
  // 设置定时任务：每天9:00
  const job1 = schedule.scheduleJob('0 9 * * *', async () => {
    console.log(`\n[定时任务] 9:00 采集任务触发`);
    try {
      await runScheduledCollection();
    } catch (err) {
      console.error(`[定时任务] 9:00 采集任务失败:`, err);
    }
  });
  
  // 设置定时任务：每天16:00
  const job2 = schedule.scheduleJob('0 16 * * *', async () => {
    console.log(`\n[定时任务] 16:00 采集任务触发`);
    try {
      await runScheduledCollection();
    } catch (err) {
      console.error(`[定时任务] 16:00 采集任务失败:`, err);
    }
  });
  
  console.log(`✅ 定时任务已设置:`);
  console.log(`   - 每天 9:00 执行数据采集`);
  console.log(`   - 每天 16:00 执行数据采集\n`);
  
  console.log(`📝 下次执行时间:`);
  console.log(`   - 9:00 任务: ${job1.nextInvocation().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`);
  console.log(`   - 16:00 任务: ${job2.nextInvocation().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}\n`);
  
  console.log(`💡 提示:`);
  console.log(`   - 查看日志: tail -f logs/scheduler.log`);
  console.log(`   - 停止调度器: kill $(cat logs/scheduler.pid)\n`);
  
  // 保持进程运行
  process.on('SIGINT', () => {
    console.log(`\n\n[${new Date().toISOString()}] 收到SIGINT信号，正在关闭调度器...`);
    job1.cancel();
    job2.cancel();
    console.log(`✅ 定时任务已取消`);
    process.exit(0);
  });
  
  process.on('SIGTERM', () => {
    console.log(`\n\n[${new Date().toISOString()}] 收到SIGTERM信号，正在关闭调度器...`);
    job1.cancel();
    job2.cancel();
    console.log(`✅ 定时任务已取消`);
    process.exit(0);
  });
}

main().catch(console.error);
