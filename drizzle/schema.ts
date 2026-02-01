import { int, mysqlEnum, mysqlTable, text, timestamp, varchar, decimal, boolean, index } from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * SKU主数据表 - 标准化的千张/千张结商品分类
 */
export const skus = mysqlTable("skus", {
  id: int("id").autoincrement().primaryKey(),
  productType: mysqlEnum("productType", ["千张", "千张结"]).notNull(),
  productForm: mysqlEnum("productForm", ["鲜", "偏干", "其他"]).notNull(),
  storageMethod: mysqlEnum("storageMethod", ["冷藏", "冷冻", "常温"]).notNull(),
  packaging: mysqlEnum("packaging", ["散装", "真空", "袋装", "盒装"]).notNull(),
  netWeightG: int("netWeightG").notNull(), // 标准化净含量（克）
  description: text("description"), // SKU补充说明
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Sku = typeof skus.$inferSelect;
export type InsertSku = typeof skus.$inferInsert;

/**
 * SKU别名映射表 - 用于处理同名异物问题（千张/百叶/豆腐皮/干豆腐等）
 */
export const skuAliases = mysqlTable("skuAliases", {
  id: int("id").autoincrement().primaryKey(),
  skuId: int("skuId").notNull(), // 关联的标准SKU ID
  aliasName: varchar("aliasName", { length: 100 }).notNull(), // 别名（如"百叶"、"豆腐皮"）
  source: varchar("source", { length: 50 }), // 别名来源（如"1688"、"京东"）
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => ({
  skuIdx: index("sku_idx").on(table.skuId),
  aliasIdx: index("alias_idx").on(table.aliasName),
}));

export type SkuAlias = typeof skuAliases.$inferSelect;
export type InsertSkuAlias = typeof skuAliases.$inferInsert;

/**
 * 城市主数据表 - 江浙沪核心城市
 */
export const cities = mysqlTable("cities", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 50 }).notNull().unique(),
  province: varchar("province", { length: 50 }).notNull(),
  priority: int("priority").default(0), // 优先级评分（动态计算）
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type City = typeof cities.$inferSelect;
export type InsertCity = typeof cities.$inferInsert;

/**
 * 门店/店铺表 - 用于O2O渠道（美团/盒马/叮咚）的门店维度数据
 */
export const stores = mysqlTable("stores", {
  id: int("id").autoincrement().primaryKey(),
  channelId: int("channelId").notNull(), // 所属渠道
  cityId: int("cityId").notNull(), // 所属城市
  storeName: varchar("storeName", { length: 200 }).notNull(), // 门店名称
  storeCode: varchar("storeCode", { length: 100 }), // 门店编码（渠道内唯一）
  address: text("address"), // 门店地址
  latitude: decimal("latitude", { precision: 10, scale: 7 }), // 纬度
  longitude: decimal("longitude", { precision: 10, scale: 7 }), // 经度
  isActive: boolean("isActive").default(true), // 是否营业
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  channelIdx: index("channel_idx").on(table.channelId),
  cityIdx: index("city_idx").on(table.cityId),
  storeCodeIdx: index("store_code_idx").on(table.storeCode),
}));

export type Store = typeof stores.$inferSelect;
export type InsertStore = typeof stores.$inferInsert;

/**
 * 渠道主数据表 - 电商平台
 */
export const channels = mysqlTable("channels", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 50 }).notNull().unique(),
  tier: int("tier").notNull().default(3), // 优先级分层（1=最高优先级，数字越大优先级越低）
  type: varchar("type", { length: 50 }), // 渠道类型（B2B_VERTICAL/B2C_RETAIL/B2C_ECOMMERCE）
  apiEnabled: boolean("apiEnabled").default(false), // 是否启用API采集
  crawlerEnabled: boolean("crawlerEnabled").default(false), // 是否启用爬虫采集
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Channel = typeof channels.$inferSelect;
export type InsertChannel = typeof channels.$inferInsert;

/**
 * 价格原始数据表 - 从各渠道采集的原始价格数据
 */
export const priceRecords = mysqlTable("priceRecords", {
  id: int("id").autoincrement().primaryKey(),
  channelId: int("channelId").notNull(),
  cityId: int("cityId").notNull(),
  skuId: int("skuId").notNull(),
  storeId: int("storeId"), // 关联门店ID（O2O渠道使用）
  productName: text("productName").notNull(), // 渠道上的原始商品标题
  originalPrice: decimal("originalPrice", { precision: 10, scale: 2 }).notNull(), // 原始标价
  couponPrice: decimal("couponPrice", { precision: 10, scale: 2 }), // 券后价
  promotionTag: varchar("promotionTag", { length: 100 }), // 促销标识（如"满减"、"秒杀"）
  shippingFee: decimal("shippingFee", { precision: 10, scale: 2 }).default("0"), // 运费/配送费
  originalUnit: varchar("originalUnit", { length: 50 }).notNull(), // 原始单位（如"500g"、"1斤"、"1件"）
  originalUnitValue: int("originalUnitValue").notNull(), // 原始单位数值（克）
  pricePerKg: decimal("pricePerKg", { precision: 10, scale: 2 }), // 折算价（元/kg）
  sourceUrl: text("sourceUrl"), // 原始商品链接
  sourceSkuId: varchar("sourceSkuId", { length: 100 }), // 渠道内商品ID
  sourceUrlHash: varchar("sourceUrlHash", { length: 64 }), // URL哈希（用于去重）
  requestMethod: varchar("requestMethod", { length: 20 }), // 请求方式（api/crawler/mock）
  
  // B端业务字段
  pricingContext: mysqlEnum("pricingContext", ["集采价", "合同价", "公开价", "活动价", "未知"]).default("未知"), // 价格语境
  accountRole: mysqlEnum("accountRole", ["食堂", "餐饮", "企业", "个人", "未知"]).default("未知"), // 账户角色
  deliveryIncluded: boolean("deliveryIncluded").default(false), // 是否含配送
  deliveryFeeNote: varchar("deliveryFeeNote", { length: 200 }), // 配送费口径说明
  
  salesProxy: int("salesProxy").default(0), // 销量代理指标（评价数/月销标识）
  stockStatus: mysqlEnum("stockStatus", ["有货", "无货", "缺货"]).default("有货"),
  dqStatus: mysqlEnum("dqStatus", ["可比", "不可比", "待人工标注"]).default("待人工标注"), // 数据质量标注
  dqReason: text("dqReason"), // 数据质量问题原因
  collectedAt: timestamp("collectedAt").notNull(), // 数据采集时间戳
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => ({
  channelIdx: index("channel_idx").on(table.channelId),
  cityIdx: index("city_idx").on(table.cityId),
  skuIdx: index("sku_idx").on(table.skuId),
  storeIdx: index("store_idx").on(table.storeId),
  dqStatusIdx: index("dq_status_idx").on(table.dqStatus),
  collectedAtIdx: index("collected_at_idx").on(table.collectedAt),
  sourceUrlHashIdx: index("source_url_hash_idx").on(table.sourceUrlHash),
}));

export type PriceRecord = typeof priceRecords.$inferSelect;
export type InsertPriceRecord = typeof priceRecords.$inferInsert;

/**
 * 采集任务配置表 - 定时任务调度配置
 */
export const collectionTasks = mysqlTable("collectionTasks", {
  id: int("id").autoincrement().primaryKey(),
  channelId: int("channelId").notNull(),
  taskName: varchar("taskName", { length: 100 }).notNull(),
  enabled: boolean("enabled").default(true),
  frequency: varchar("frequency", { length: 50 }).notNull(), // 采集频率（如"每天2次"）
  cronExpression: varchar("cronExpression", { length: 100 }), // Cron表达式
  lastRunAt: timestamp("lastRunAt"),
  nextRunAt: timestamp("nextRunAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CollectionTask = typeof collectionTasks.$inferSelect;
export type InsertCollectionTask = typeof collectionTasks.$inferInsert;

/**
 * 预警规则配置表 - 智能预警规则
 */
export const alertRules = mysqlTable("alertRules", {
  id: int("id").autoincrement().primaryKey(),
  ruleName: varchar("ruleName", { length: 100 }).notNull(),
  ruleType: mysqlEnum("ruleType", ["低价预警", "价格波动", "缺货下架"]).notNull(),
  enabled: boolean("enabled").default(true),
  threshold: decimal("threshold", { precision: 10, scale: 2 }), // 阈值（如20表示20%）
  notificationMethod: mysqlEnum("notificationMethod", ["邮件", "企业微信", "飞书"]).default("邮件"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type AlertRule = typeof alertRules.$inferSelect;
export type InsertAlertRule = typeof alertRules.$inferInsert;

/**
 * 预警记录表 - 触发的预警历史
 */
export const alertLogs = mysqlTable("alertLogs", {
  id: int("id").autoincrement().primaryKey(),
  ruleId: int("ruleId").notNull(),
  channelId: int("channelId").notNull(),
  cityId: int("cityId").notNull(),
  skuId: int("skuId").notNull(),
  alertMessage: text("alertMessage").notNull(),
  triggerValue: decimal("triggerValue", { precision: 10, scale: 2 }), // 触发值
  notificationSent: boolean("notificationSent").default(false),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => ({
  ruleIdx: index("rule_idx").on(table.ruleId),
  createdAtIdx: index("created_at_idx").on(table.createdAt),
}));

export type AlertLog = typeof alertLogs.$inferSelect;
export type InsertAlertLog = typeof alertLogs.$inferInsert;

/**
 * 区域评分表 - 城市市场拓展优先级评分
 */
export const regionScores = mysqlTable("regionScores", {
  id: int("id").autoincrement().primaryKey(),
  cityId: int("cityId").notNull().unique(),
  salesScore: decimal("salesScore", { precision: 10, scale: 2 }).default("0"), // 销量得分
  competitionScore: decimal("competitionScore", { precision: 10, scale: 2 }).default("0"), // 竞争热度得分
  priceScore: decimal("priceScore", { precision: 10, scale: 2 }).default("0"), // 价格水平得分
  totalScore: decimal("totalScore", { precision: 10, scale: 2 }).default("0"), // 综合得分
  recommendation: text("recommendation"), // 推荐结论
  calculatedAt: timestamp("calculatedAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type RegionScore = typeof regionScores.$inferSelect;
export type InsertRegionScore = typeof regionScores.$inferInsert;
