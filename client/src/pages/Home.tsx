import DashboardLayout from "@/components/DashboardLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BarChart3, TrendingUp, MapPin, Bell, Database, Settings } from "lucide-react";
import { Link } from "wouter";

export default function Home() {
  const features = [
    {
      title: "SKU管理",
      description: "管理千张和千张结的标准化SKU字典",
      icon: Database,
      href: "/sku",
      color: "text-blue-600",
    },
    {
      title: "价格趋势",
      description: "查看不同渠道的价格分布和30天历史趋势",
      icon: TrendingUp,
      href: "/price-trend",
      color: "text-green-600",
    },
    {
      title: "城市对比",
      description: "横向比较江浙沪8个核心城市的市场表现",
      icon: MapPin,
      href: "/city-comparison",
      color: "text-purple-600",
    },
    {
      title: "智能预警",
      description: "监测低价竞争、价格波动、商品缺货等异常情况",
      icon: Bell,
      href: "/alerts",
      color: "text-red-600",
    },
    {
      title: "区域评分",
      description: "查看各城市的市场拓展优先级评分和建议",
      icon: BarChart3,
      href: "/region-score",
      color: "text-orange-600",
    },
    {
      title: "数据管理",
      description: "查看原始数据、配置采集任务和监控数据质量",
      icon: Settings,
      href: "/data",
      color: "text-gray-600",
    },
  ];

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">千张/千张结多渠道价格监控系统</h1>
          <p className="text-muted-foreground mt-2">
            实时掌握江浙沪地区千张和千张结产品的多平台价格动态，识别市场拓展机会
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => {
            const Icon = feature.icon;
            return (
              <Link key={feature.href} href={feature.href}>
                <Card className="cursor-pointer transition-all hover:shadow-lg hover:border-primary/50">
                  <CardHeader>
                    <div className="flex items-center gap-3">
                      <div className={`rounded-lg bg-background p-2 ${feature.color}`}>
                        <Icon className="h-6 w-6" />
                      </div>
                      <CardTitle className="text-foreground">{feature.title}</CardTitle>
                    </div>
                    <CardDescription className="text-muted-foreground">{feature.description}</CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            );
          })}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-foreground">系统概览</CardTitle>
            <CardDescription className="text-muted-foreground">当前监控状态和关键指标</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 md:grid-cols-4">
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">监控城市</p>
                <p className="text-2xl font-bold text-foreground">8</p>
                <p className="text-xs text-muted-foreground">江浙沪核心城市</p>
              </div>
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">监控渠道</p>
                <p className="text-2xl font-bold text-foreground">8</p>
                <p className="text-xs text-muted-foreground">主流电商平台</p>
              </div>
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">SKU数量</p>
                <p className="text-2xl font-bold text-foreground">-</p>
                <p className="text-xs text-muted-foreground">标准化商品分类</p>
              </div>
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">价格记录</p>
                <p className="text-2xl font-bold text-foreground">-</p>
                <p className="text-xs text-muted-foreground">历史采集数据</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
