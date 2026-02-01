# 连续采集验证方案（Checkpoint 2）

## 一、验收目标

**核心要求**：验证系统能够稳定、连续地采集数据，数据缺失率<5%

### 验收标准
- **采集频率**：每天2次（9:00、16:00）
- **验证周期**：连续7天
- **数据缺失率**：<5%（期望216条/次，实际≥205条/次）
- **可比数据率**：≥70%（目标≥99%）
- **自动化程度**：无需人工干预

## 二、技术实现

### 2.1 定时任务调度

**方案选择**：使用`node-schedule`库实现定时任务

**核心组件**：
1. `scripts/scheduler.mjs` - 定时任务调度器（持续运行）
2. `scripts/scheduled_collection.mjs` - 单次采集任务执行器
3. `scripts/collect-prices.ts` - 数据采集核心脚本

### 2.2 调度器配置

```javascript
// 每天9:00执行
schedule.scheduleJob('0 9 * * *', async () => {
  await runScheduledCollection();
});

// 每天16:00执行
schedule.scheduleJob('0 16 * * *', async () => {
  await runScheduledCollection();
});
```

### 2.3 数据缺失率计算

```javascript
// 期望记录数：9城 × 2渠道 × 12SKU = 216条/次
const expectedRecords = 9 * 2 * 12;

// 实际记录数：查询最近1小时内的采集记录
const actualRecords = await db.query(`
  SELECT COUNT(*) FROM priceRecords
  WHERE collectedAt >= DATE_SUB(NOW(), INTERVAL 1 HOUR)
`);

// 缺失率
const gapRate = (expectedRecords - actualRecords) / expectedRecords * 100;
```

## 三、监控指标

### 3.1 采集成功率

| 指标 | 计算方式 | 目标值 |
|------|---------|--------|
| 采集成功率 | 成功次数 / 总次数 × 100% | ≥95% |
| 平均耗时 | 总耗时 / 采集次数 | <60秒 |
| 数据缺失率 | (期望记录数 - 实际记录数) / 期望记录数 × 100% | <5% |
| 可比数据率 | 可比记录数 / 总记录数 × 100% | ≥70% |

### 3.2 每日采集报告

**报告内容**：
- 采集次数（期望14次/周）
- 成功次数与成功率
- 平均耗时
- 平均缺失率
- 当日总记录数
- 每次采集的详细统计（时间、状态、耗时、覆盖情况、缺失情况）

**报告路径**：`docs/collection_reports/daily_YYYY-MM-DD.md`

### 3.3 7日汇总报告

**报告内容**：
- 7日总采集次数
- 7日平均成功率
- 7日平均缺失率
- 数据覆盖趋势图（城市、渠道、SKU）
- 异常事件记录
- 验收结论（是否通过<5%缺失率标准）

**报告路径**：`docs/CONTINUOUS_COLLECTION_7DAY_REPORT.md`

## 四、使用指南

### 4.1 启动定时任务

```bash
# 前台运行（测试用）
cd /home/ubuntu/qianzhang-monitor
node scripts/scheduler.mjs

# 后台运行（生产环境）
nohup node scripts/scheduler.mjs > logs/scheduler.log 2>&1 &

# 查看PID
cat logs/scheduler.pid

# 查看日志
tail -f logs/scheduler.log
```

### 4.2 手动触发采集

```bash
# 手动运行单次采集
node scripts/scheduled_collection.mjs
```

### 4.3 停止定时任务

```bash
# 方式1：使用PID文件
kill $(cat logs/scheduler.pid)

# 方式2：查找进程并停止
ps aux | grep scheduler.mjs
kill <PID>
```

### 4.4 查看采集日志

```bash
# 查看当日采集日志（JSONL格式）
cat logs/collection_$(date +%Y-%m-%d).jsonl | jq .

# 查看当日采集报告（Markdown格式）
cat docs/collection_reports/daily_$(date +%Y-%m-%d).md
```

## 五、验证流程

### Day 1-7：连续采集

1. **启动调度器**（Day 1 上午）
   ```bash
   nohup node scripts/scheduler.mjs > logs/scheduler.log 2>&1 &
   ```

2. **每日检查**（每天晚上）
   - 查看当日采集报告：`docs/collection_reports/daily_YYYY-MM-DD.md`
   - 检查缺失率是否<5%
   - 检查采集成功率是否≥95%
   - 记录异常事件

3. **持续监控**
   - 监控调度器进程状态：`ps aux | grep scheduler.mjs`
   - 监控磁盘空间：`df -h`
   - 监控数据库连接：`SHOW PROCESSLIST`

### Day 8：生成7日汇总报告

```bash
# 运行7日汇总报告生成脚本（待实现）
node scripts/generate_7day_report.mjs
```

### Day 8：验收评估

**通过标准**：
- ✅ 7日内至少完成13次采集（允许1次失败）
- ✅ 7日平均缺失率<5%
- ✅ 7日平均可比数据率≥70%
- ✅ 无连续2次采集失败
- ✅ 无单日缺失率>10%的情况

## 六、当前状态

### 已完成
- ✅ 定时任务调度器（`scripts/scheduler.mjs`）
- ✅ 单次采集执行器（`scripts/scheduled_collection.mjs`）
- ✅ 数据缺失率计算逻辑
- ✅ 每日采集报告生成逻辑
- ✅ 采集日志记录（JSONL格式）
- ✅ node-schedule依赖安装

### 待完成
- [ ] 启动定时任务调度器（需要用户确认）
- [ ] 连续运行7天
- [ ] 生成7日汇总报告脚本（`scripts/generate_7day_report.mjs`）
- [ ] 验收评估

## 七、风险与应对

### 风险1：调度器进程意外退出

**应对措施**：
- 使用`pm2`或`systemd`管理进程，自动重启
- 设置进程监控告警

### 风险2：数据库连接超时

**应对措施**：
- 每次采集前重新建立数据库连接
- 设置连接超时重试机制

### 风险3：磁盘空间不足

**应对措施**：
- 定期清理旧日志文件（保留30天）
- 监控磁盘使用率，设置告警阈值

### 风险4：采集脚本bug导致数据异常

**应对措施**：
- 每次采集前备份数据库
- 设置数据质量监控告警
- 保留原始JSONL文件用于回溯

## 八、下一步行动

### 立即执行
1. **启动定时任务调度器**
   ```bash
   cd /home/ubuntu/qianzhang-monitor
   nohup node scripts/scheduler.mjs > logs/scheduler.log 2>&1 &
   ```

2. **手动触发一次采集验证**
   ```bash
   node scripts/scheduled_collection.mjs
   ```

3. **查看采集报告**
   ```bash
   cat docs/collection_reports/daily_$(date +%Y-%m-%d).md
   ```

### 7天后执行
1. **生成7日汇总报告**
2. **评估验收结果**
3. **如果通过验收，进入Checkpoint 3**

---

**文档版本**: v1.0  
**最后更新**: 2026-02-01  
**维护人**: 千张监控系统团队
