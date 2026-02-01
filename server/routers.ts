import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { z } from "zod";
import * as db from "./db";
import * as aggregation from "./aggregation";

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),

  // SKU Management
  sku: router({
    list: protectedProcedure.query(async () => {
      return await db.getAllSkus();
    }),
    
    getById: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        return await db.getSkuById(input.id);
      }),
    
    create: protectedProcedure
      .input(z.object({
        productType: z.enum(["千张", "千张结"]),
        productForm: z.enum(["鲜", "偏干", "其他"]),
        storageMethod: z.enum(["冷藏", "冷冻", "常温"]),
        packaging: z.enum(["散装", "真空", "袋装", "盒装"]),
        netWeightG: z.number().positive(),
        description: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        return await db.createSku(input);
      }),
    
    update: protectedProcedure
      .input(z.object({
        id: z.number(),
        productType: z.enum(["千张", "千张结"]).optional(),
        productForm: z.enum(["鲜", "偏干", "其他"]).optional(),
        storageMethod: z.enum(["冷藏", "冷冻", "常温"]).optional(),
        packaging: z.enum(["散装", "真空", "袋装", "盒装"]).optional(),
        netWeightG: z.number().positive().optional(),
        description: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        await db.updateSku(id, data);
        return { success: true };
      }),
    
    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await db.deleteSku(input.id);
        return { success: true };
      }),
  }),

  // City Management
  city: router({
    list: publicProcedure.query(async () => {
      return await db.getAllCities();
    }),
    
    getById: publicProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        return await db.getCityById(input.id);
      }),
  }),

  // Channel Management
  channel: router({
    list: publicProcedure.query(async () => {
      return await db.getAllChannels();
    }),
    
    getById: publicProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        return await db.getChannelById(input.id);
      }),
  }),

  // Price Records
  price: router({
    list: protectedProcedure
      .input(z.object({
        channelId: z.number().optional(),
        cityId: z.number().optional(),
        skuId: z.number().optional(),
        startDate: z.date().optional(),
        endDate: z.date().optional(),
        limit: z.number().optional(),
      }))
      .query(async ({ input }) => {
        return await db.getPriceRecordsByFilters(input);
      }),
    
    create: publicProcedure
      .input(z.object({
        channelId: z.number(),
        cityId: z.number(),
        skuId: z.number(),
        storeId: z.number().optional(),
        productName: z.string(),
        originalPrice: z.string(),
        couponPrice: z.string().optional(),
        promotionTag: z.string().optional(),
        shippingFee: z.string().optional(),
        originalUnit: z.string(),
        originalUnitValue: z.number(),
        pricePerKg: z.string().optional(),
        sourceUrl: z.string().optional(),
        sourceSkuId: z.string().optional(),
        sourceUrlHash: z.string().optional(),
        salesProxy: z.number().optional(),
        stockStatus: z.enum(["有货", "无货", "缺货"]).optional(),
        dqStatus: z.enum(["可比", "不可比", "待人工标注"]).optional(),
        dqReason: z.string().optional(),
        collectedAt: z.date(),
      }))
      .mutation(async ({ input }) => {
        return await db.createPriceRecord(input);
      }),
    
    // 获取价格趋势数据（用于看板1）- 从聚合文件读取
    trendData: publicProcedure
      .input(z.object({
        skuId: z.number(),
        cityIds: z.array(z.number()),
        days: z.number().default(30),
      }))
      .query(async ({ input }) => {
        return await aggregation.getPriceTrendsBySkuAndCities(
          input.skuId,
          input.cityIds
        );
      }),
    
    // 获取城市对比数据（用于看板2）- 从聚合文件读取
    cityComparison: publicProcedure
      .input(z.object({
        skuId: z.number(),
      }))
      .query(async ({ input }) => {
        const data = await aggregation.getCityComparisonBySku(input.skuId);
        
        // 转换为前端需要的格式
        const result = data.map(item => ({
          cityId: item.cityId,
          avgPrice: item.avgPrice,
          volatilityCoefficient: item.priceRange / item.avgPrice,
          avgSalesProxy: item.avgSalesProxy,
          channelCoverage: item.channelCoverage,
        }));
        
        return result;
      }),
  }),

  // Collection Tasks
  task: router({
    list: protectedProcedure.query(async () => {
      return await db.getAllCollectionTasks();
    }),
    
    create: protectedProcedure
      .input(z.object({
        channelId: z.number(),
        taskName: z.string(),
        enabled: z.boolean().optional(),
        frequency: z.string(),
        cronExpression: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        return await db.createCollectionTask(input);
      }),
    
    update: protectedProcedure
      .input(z.object({
        id: z.number(),
        enabled: z.boolean().optional(),
        frequency: z.string().optional(),
        cronExpression: z.string().optional(),
        lastRunAt: z.date().optional(),
        nextRunAt: z.date().optional(),
      }))
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        await db.updateCollectionTask(id, data);
        return { success: true };
      }),
  }),

  // Alert Rules
  alert: router({
    listRules: protectedProcedure.query(async () => {
      return await db.getAllAlertRules();
    }),
    
    createRule: protectedProcedure
      .input(z.object({
        ruleName: z.string(),
        ruleType: z.enum(["低价预警", "价格波动", "缺货下架"]),
        enabled: z.boolean().optional(),
        threshold: z.string().optional(), // decimal as string
        notificationMethod: z.enum(["邮件", "企业微信", "飞书"]).optional(),
      }))
      .mutation(async ({ input }) => {
        return await db.createAlertRule(input);
      }),
    
    updateRule: protectedProcedure
      .input(z.object({
        id: z.number(),
        ruleName: z.string().optional(),
        enabled: z.boolean().optional(),
        threshold: z.string().optional(),
        notificationMethod: z.enum(["邮件", "企业微信", "飞书"]).optional(),
      }))
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        await db.updateAlertRule(id, data);
        return { success: true };
      }),
    
    listLogs: protectedProcedure
      .input(z.object({
        limit: z.number().optional(),
      }))
      .query(async ({ input }) => {
        return await db.getAlertLogs(input.limit);
      }),
  }),

  // Region Scores
  region: router({
    // 从聚合文件读取区域评分（v2版本）
    listScoresV2: publicProcedure.query(async () => {
      return await aggregation.getRegionScores();
    }),
    
    listScores: publicProcedure.query(async () => {
      return await db.getAllRegionScores();
    }),
    
    getScoreByCity: publicProcedure
      .input(z.object({ cityId: z.number() }))
      .query(async ({ input }) => {
        return await db.getRegionScoreByCityId(input.cityId);
      }),
    
    calculateScores: protectedProcedure.mutation(async () => {
      // 获取所有城市
      const cities = await db.getAllCities();
      
      // 为每个城市计算评分
      for (const city of cities) {
        // 获取该城市的所有价格记录
        const records = await db.getPriceRecordsByFilters({
          cityId: city.id,
          limit: 1000,
        });
        
        if (records.length === 0) {
          await db.upsertRegionScore({
            cityId: city.id,
            salesScore: "0",
            competitionScore: "0",
            priceScore: "0",
            totalScore: "0",
            recommendation: "暂无数据",
          });
          continue;
        }
        
        // 计算销量得分（基于平均销量代理指标）
        const avgSalesProxy = records.reduce((sum, r) => sum + (r.salesProxy || 0), 0) / records.length;
        const salesScore = Math.min(100, avgSalesProxy / 10); // 简化计算
        
        // 计算竞争热度得分（基于记录数量）
        const competitionScore = Math.min(100, records.length / 10);
        
        // 计算价格水平得分（基于平均价格）
        const avgPrice = records.reduce((sum, r) => {
          return sum + (r.pricePerKg ? parseFloat(r.pricePerKg) : 0);
        }, 0) / records.length;
        const priceScore = avgPrice > 0 ? Math.min(100, avgPrice / 0.5) : 0;
        
        // 综合得分（加权平均）
        const totalScore = (salesScore * 0.4 + competitionScore * 0.3 + priceScore * 0.3);
        
        // 生成推荐结论
        let recommendation = "";
        if (totalScore >= 80) {
          recommendation = "高优先级市场，建议优先拓展";
        } else if (totalScore >= 60) {
          recommendation = "中等优先级市场，可考虑拓展";
        } else if (totalScore >= 40) {
          recommendation = "低优先级市场，建议观望";
        } else {
          recommendation = "暂不建议拓展";
        }
        
        await db.upsertRegionScore({
          cityId: city.id,
          salesScore: salesScore.toFixed(2),
          competitionScore: competitionScore.toFixed(2),
          priceScore: priceScore.toFixed(2),
          totalScore: totalScore.toFixed(2),
          recommendation,
        });
      }
      
      return { success: true };
    }),
  }),
});

export type AppRouter = typeof appRouter;
