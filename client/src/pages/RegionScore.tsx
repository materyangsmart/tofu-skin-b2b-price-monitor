import DashboardLayout from "@/components/DashboardLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { trpc } from "@/lib/trpc";
import { AlertCircle, TrendingUp, TrendingDown, Minus } from "lucide-react";

export default function RegionScore() {
  const { data: scores, isLoading } = trpc.region.listScoresV2.useQuery();
  const { data: cities } = trpc.city.list.useQuery();

  // 按总分排序
  const sortedScores = scores ? [...scores].sort((a, b) => b.totalScore - a.totalScore) : [];

  // 优先级颜色映射
  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case "P0": return "bg-red-500 text-white";
      case "P1": return "bg-orange-500 text-white";
      case "P2": return "bg-yellow-500 text-white";
      case "P3": return "bg-gray-500 text-white";
      case "缺数据待采集": return "bg-blue-500 text-white";
      default: return "bg-gray-400 text-white";
    }
  };

  // 获取城市名称
  const getCityName = (cityId: number) => {
    return cities?.find(c => c.id === cityId)?.name || `城市${cityId}`;
  };

  // 获取趋势图标
  const getTrendIcon = (score: number) => {
    if (score >= 60) return <TrendingUp className="h-4 w-4 text-green-500" />;
    if (score >= 40) return <Minus className="h-4 w-4 text-yellow-500" />;
    return <TrendingDown className="h-4 w-4 text-red-500" />;
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">区域优先级评分</h1>
          <p className="text-muted-foreground mt-2">
            基于销量、竞争热度、价格水平和价格稳定性的综合评分，帮助决策市场拓展优先级
          </p>
        </div>

        {isLoading ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-muted-foreground">加载中...</p>
            </CardContent>
          </Card>
        ) : !scores || scores.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-muted-foreground">暂无评分数据</p>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* 评分说明 */}
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">评分维度说明</CardTitle>
                <CardDescription className="text-muted-foreground">
                  综合评分由四个维度加权计算得出
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-4 md:grid-cols-4">
                  <div className="space-y-2">
                    <h3 className="font-semibold text-foreground">销量得分 (40%)</h3>
                    <p className="text-sm text-muted-foreground">
                      基于销量代理指标（评价数、月销标识）
                    </p>
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-semibold text-foreground">竞争热度 (30%)</h3>
                    <p className="text-sm text-muted-foreground">
                      基于渠道覆盖率和商品数量
                    </p>
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-semibold text-foreground">价格水平 (20%)</h3>
                    <p className="text-sm text-muted-foreground">
                      价格越高说明市场接受度越好
                    </p>
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-semibold text-foreground">价格稳定性 (10%)</h3>
                    <p className="text-sm text-muted-foreground">
                      价格越稳定说明市场越成熟
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* 评分列表 */}
            <div className="grid gap-4">
              {sortedScores.map((score, index) => {
                const cityName = getCityName(score.cityId);
                const hasWarning = score.warning && score.warning !== "";
                
                return (
                  <Card key={score.cityId} className="hover:shadow-lg transition-shadow">
                    <CardHeader>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-primary text-primary-foreground font-bold">
                            {index + 1}
                          </div>
                          <div>
                            <CardTitle className="text-foreground flex items-center gap-2">
                              {cityName}
                              {getTrendIcon(score.totalScore)}
                            </CardTitle>
                            <CardDescription className="text-muted-foreground">
                              样本量: {score.sampleSize} | 渠道覆盖: {score.channelCount} | 覆盖天数: {score.coverageDays}
                            </CardDescription>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-3xl font-bold text-foreground">
                            {score.totalScore.toFixed(1)}
                          </div>
                          <Badge className={getPriorityColor(score.priority)}>
                            {score.priority}
                          </Badge>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {/* 警告信息 */}
                      {hasWarning && (
                        <div className="flex items-start gap-2 p-3 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-md">
                          <AlertCircle className="h-5 w-5 text-yellow-600 dark:text-yellow-500 flex-shrink-0 mt-0.5" />
                          <p className="text-sm text-yellow-800 dark:text-yellow-200">
                            {score.warning}
                          </p>
                        </div>
                      )}

                      {/* 维度得分 */}
                      <div className="grid gap-3 md:grid-cols-4">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-muted-foreground">销量得分</span>
                            <span className="text-sm font-semibold text-foreground">
                              {score.salesScore.toFixed(1)}
                            </span>
                          </div>
                          <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-500 transition-all"
                              style={{ width: `${score.salesScore}%` }}
                            />
                          </div>
                        </div>
                        
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-muted-foreground">竞争热度</span>
                            <span className="text-sm font-semibold text-foreground">
                              {score.competitionScore.toFixed(1)}
                            </span>
                          </div>
                          <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-green-500 transition-all"
                              style={{ width: `${score.competitionScore}%` }}
                            />
                          </div>
                        </div>
                        
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-muted-foreground">价格水平</span>
                            <span className="text-sm font-semibold text-foreground">
                              {score.priceLevelScore.toFixed(1)}
                            </span>
                          </div>
                          <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-orange-500 transition-all"
                              style={{ width: `${score.priceLevelScore}%` }}
                            />
                          </div>
                        </div>
                        
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-muted-foreground">价格稳定性</span>
                            <span className="text-sm font-semibold text-foreground">
                              {score.priceStabilityScore.toFixed(1)}
                            </span>
                          </div>
                          <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-purple-500 transition-all"
                              style={{ width: `${score.priceStabilityScore}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      {/* 市场数据 */}
                      <div className="grid gap-3 md:grid-cols-2 pt-2 border-t">
                        <div>
                          <span className="text-sm text-muted-foreground">平均价格</span>
                          <p className="text-lg font-semibold text-foreground">
                            {score.avgPrice ? `${score.avgPrice.toFixed(2)} 元/kg` : "N/A"}
                          </p>
                        </div>
                        <div>
                          <span className="text-sm text-muted-foreground">价格波动系数 (CV)</span>
                          <p className="text-lg font-semibold text-foreground">
                            {score.priceCV ? score.priceCV.toFixed(4) : "N/A"}
                          </p>
                        </div>
                      </div>

                      {/* 推荐理由 */}
                      <div className="pt-2 border-t">
                        <p className="text-sm text-muted-foreground mb-1">推荐理由</p>
                        <p className="text-foreground">{score.recommendation}</p>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
