# 千张/千张结多渠道价格监控系统 - 进度报告

**报告时间**: 2026-02-01  
**当前阶段**: 数据采集框架搭建（绕过db:push阻塞）

---

## 一、已完成工作

### 1. 类型兼容性问题修复 ✅

**问题**: zod 4.x 与 react-hook-form 类型不兼容  
**解决方案**: 降级到稳定版本组合
- zod: 4.1.12 → 3.23.8
- @hookform/resolvers: 5.2.2 → 3.3.4
- **验收**: `pnpm check` 通过，无TypeScript错误

### 2. 数据库Schema完善 ✅

按照TPM要求补充三类关键表/字段：

**A) 规格/口径相关**
- ✅ 新增 `skuAliases` 表：SKU别名映射（千张/百叶/豆腐皮/干豆腐等）
- ✅ `skus` 表：已有二级分类字段（productForm, storageMethod, packaging）

**B) 城市与门店维度**
- ✅ 新增 `stores` 表：门店维度数据（支持O2O渠道：美团/盒马/叮咚）
- ✅ 包含门店编码、地址、经纬度、营业状态等字段

**C) 数据质量与审计**
- ✅ `priceRecords` 表完善：
  - 原始标价 (`originalPrice`)、券后价 (`couponPrice`)、促销标识 (`promotionTag`)
  - 运费/配送费 (`shippingFee`)
  - 原始单位 (`originalUnit`) 和数值 (`originalUnitValue`)
  - 渠道内商品ID (`sourceSkuId`)、URL哈希 (`sourceUrlHash`)
  - **数据质量标注** (`dqStatus`: 可比/不可比/待人工标注)
  - 数据质量问题原因 (`dqReason`)

**状态**: Schema已更新，但 `pnpm db:push` 卡在交互式确认，暂未推送到数据库

### 3. SKU字典冻结 ✅

**文件**: `data/sku_master_v1.json`

**城市清单** (9个样板城市):
- 江苏: 苏州、无锡、常州、镇江、南京
- 浙江: 嘉兴、杭州、宁波、金华

**SKU清单** (12个标准SKU):
- 千张: 散装1kg、袋装500g/1kg/2kg/5kg、偏干袋装500g/1kg
- 千张结: 袋装200g/500g/1kg/2kg/5kg

**渠道分级**:
- Tier 1: 1688（B2B）、京东（B2C）
- Tier 2: 拼多多
- Tier 3: 抖音、美团、盒马、叮咚

**换算规则**:
- g → kg: ×0.001
- 斤 → kg: ×0.5
- 两 → kg: ×0.05
- 件（默认）→ kg: 500g

### 4. 数据采集框架实现 ✅

**文件**: 
- `scripts/collector.mjs` - 单渠道单城市采集器
- `scripts/batch_collect.mjs` - 批量采集脚本

**核心功能**:
- ✅ 单位解析与换算（支持g/kg/斤/两/件）
- ✅ 价格标准化（统一为元/kg）
- ✅ SKU自动匹配（基于商品名称和规格）
- ✅ 数据质量标注（可比/不可比/待人工标注）
- ✅ 输出格式：JSONL（每行一个JSON对象）

**已验证渠道**:
- ✅ 1688（B2B）- 模拟采集通过
- ✅ 京东（B2C）- 模拟采集通过

**测试结果**:
```
[1688] 杭州 - 2条记录 - 100%可比
[京东] 苏州 - 2条记录 - 100%可比
```

**输出示例** (`data/raw_prices/1688_杭州_2026-02-01T09-34-04.jsonl`):
```json
{
  "channelId": 1,
  "channelName": "1688",
  "cityId": 7,
  "cityName": "杭州",
  "skuId": 2,
  "productName": "新鲜千张 豆腐皮 500g袋装",
  "originalPrice": 8.5,
  "couponPrice": null,
  "promotionTag": null,
  "shippingFee": 0,
  "originalUnit": "500g",
  "originalUnitValue": 500,
  "pricePerKg": "17.00",
  "sourceUrl": "https://detail.1688.com/offer/123456.html",
  "sourceSkuId": "1688_123456",
  "sourceUrlHash": "aHR0cHM6Ly9kZXRhaWwuMTY4OC5jb20v",
  "salesProxy": 1250,
  "stockStatus": "有货",
  "dqStatus": "可比",
  "dqReason": null,
  "collectedAt": "2026-02-01T09:34:04.447Z"
}
```

---

## 二、当前阻塞问题

### db:push 卡在交互式确认

**问题描述**:
- `pnpm db:push` 执行 `drizzle-kit generate && drizzle-kit migrate`
- drizzle-kit 检测到大量schema变更，询问字段是"create"还是"rename"
- 无法通过管道自动化（`yes` 命令无效）

**根本原因**:
- drizzle-kit 的交互式CLI在非TTY环境下无法正常工作
- 大量字段变更（storeId, originalPrice, couponPrice等10+字段）触发多次确认

**已尝试方案**:
- ❌ `echo "" | pnpm drizzle-kit push` - 无效
- ❌ `yes "" | pnpm drizzle-kit push` - 管道断开
- ❌ shell `send` 命令逐个确认 - 需要手动操作每个字段

**临时绕过策略**:
- ✅ 采集数据先落地到JSONL文件
- ✅ 等db:push修复后批量导入数据库

---

## 三、下一步工作

### 短期（等待db:push修复）

1. **手动完成drizzle交互式确认**（需要人工介入）
   - 逐个确认10+个字段为"create column"
   - 或者：清空现有数据库表，重新生成schema

2. **批量导入JSONL数据到数据库**
   - 编写导入脚本 `scripts/import_jsonl_to_db.mjs`
   - 验证数据完整性

3. **实现数据清洗与标准化逻辑**
   - 处理同名异物问题
   - 完善SKU匹配规则
   - 数据质量检查

### 中期（本周内）

4. **构建聚合视图与统计逻辑**
   - P10/P50/P90价格分位数
   - 30天价格趋势
   - 城市对比数据

5. **实现智能预警系统**
   - 低价预警（低于P10）
   - 价格波动预警（24小时±20%）
   - 缺货/下架预警

6. **实现区域优先级评分模型**
   - 销量得分（基于代理指标）
   - 竞争热度得分
   - 价格水平得分
   - 综合评分与推荐

### 长期（第二周+）

7. **Tier 2/3渠道接入**
   - 拼多多（Tier 2）
   - 抖音/美团/盒马/叮咚（Tier 3，上海/杭州试点）

8. **完善前端看板**
   - 价格趋势看板（连接真实数据）
   - 城市对比看板（连接真实数据）
   - 数据管理后台

9. **系统集成测试与交付**
   - 端到端数据流测试
   - 性能测试与优化
   - 编写使用文档

---

## 四、风险与建议

### 风险

1. **drizzle-kit交互式确认阻塞主线**
   - 影响: 无法入库，看板无法展示真实数据
   - 缓解: 已采用JSONL本地存储绕过

2. **真实API接入可能遇到反爬/限流**
   - 影响: 数据采集不稳定
   - 缓解: 需要代理池、请求频率控制、User-Agent轮换

3. **SKU自动匹配准确率未知**
   - 影响: 数据质量问题
   - 缓解: 已实现dqStatus标注，待人工审核

### 建议

1. **优先解决db:push问题**
   - 方案A: 手动完成交互式确认（5分钟）
   - 方案B: 使用 `drizzle-kit push --force`（如果支持）
   - 方案C: 清空数据库表，重新生成schema

2. **加快Tier 1渠道真实API接入**
   - 1688: 使用开放平台API（需申请）
   - 京东: 使用联盟API或爬虫（需代理）

3. **建立数据质量监控机制**
   - 每日统计"可比/不可比/待标注"比例
   - 异常数据自动告警

---

## 五、交付物清单

### 已交付

- ✅ `data/sku_master_v1.json` - SKU字典v1（冻结版）
- ✅ `scripts/collector.mjs` - 数据采集器
- ✅ `scripts/batch_collect.mjs` - 批量采集脚本
- ✅ `data/raw_prices/*.jsonl` - 采集数据样例

### 待交付

- ⏳ 需求说明书（PRD）
- ⏳ 数据采集方案与可行性评估
- ⏳ MVP原型系统（可运行）
- ⏳ 区域优先级评分模型
- ⏳ 使用文档

---

**报告人**: Manus AI Agent  
**下次更新**: db:push问题解决后
