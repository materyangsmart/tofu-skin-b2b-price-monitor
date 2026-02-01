import DashboardLayout from "@/components/DashboardLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function AlertManagement() {
  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">AlertManagement</h1>
          <p className="text-muted-foreground mt-2">功能开发中...</p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="text-foreground">即将推出</CardTitle>
            <CardDescription className="text-muted-foreground">此功能正在开发中</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">敬请期待</p>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
