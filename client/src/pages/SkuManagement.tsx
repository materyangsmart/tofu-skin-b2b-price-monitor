import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

const skuFormSchema = z.object({
  productType: z.enum(["千张", "千张结"]),
  productForm: z.enum(["鲜", "偏干", "其他"]),
  storageMethod: z.enum(["冷藏", "冷冻", "常温"]),
  packaging: z.enum(["散装", "真空", "袋装", "盒装"]),
  netWeightG: z.coerce.number().positive("净含量必须大于0"),
  description: z.string().optional(),
});

type SkuFormValues = z.infer<typeof skuFormSchema>;

export default function SkuManagement() {
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [editingSku, setEditingSku] = useState<any>(null);

  const { data: skus, isLoading, refetch } = trpc.sku.list.useQuery();
  const createMutation = trpc.sku.create.useMutation();
  const updateMutation = trpc.sku.update.useMutation();
  const deleteMutation = trpc.sku.delete.useMutation();

  const form = useForm<SkuFormValues>({
    resolver: zodResolver(skuFormSchema),
    defaultValues: {
      productType: "千张",
      productForm: "鲜",
      storageMethod: "冷藏",
      packaging: "盒装",
      netWeightG: 500,
      description: "",
    },
  });

  const handleCreate = async (values: SkuFormValues) => {
    try {
      await createMutation.mutateAsync(values);
      toast.success("SKU创建成功");
      setIsCreateDialogOpen(false);
      form.reset();
      refetch();
    } catch (error) {
      toast.error("创建失败: " + (error as Error).message);
    }
  };

  const handleEdit = (sku: any) => {
    setEditingSku(sku);
    form.reset({
      productType: sku.productType,
      productForm: sku.productForm,
      storageMethod: sku.storageMethod,
      packaging: sku.packaging,
      netWeightG: sku.netWeightG,
      description: sku.description || "",
    });
  };

  const handleUpdate = async (values: SkuFormValues) => {
    if (!editingSku) return;
    try {
      await updateMutation.mutateAsync({ id: editingSku.id, ...values });
      toast.success("SKU更新成功");
      setEditingSku(null);
      form.reset();
      refetch();
    } catch (error) {
      toast.error("更新失败: " + (error as Error).message);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("确定要删除这个SKU吗？")) return;
    try {
      await deleteMutation.mutateAsync({ id });
      toast.success("SKU删除成功");
      refetch();
    } catch (error) {
      toast.error("删除失败: " + (error as Error).message);
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground">SKU管理</h1>
            <p className="text-muted-foreground mt-2">管理千张和千张结的标准化商品分类</p>
          </div>
          <Dialog open={isCreateDialogOpen || !!editingSku} onOpenChange={(open) => {
            if (!open) {
              setIsCreateDialogOpen(false);
              setEditingSku(null);
              form.reset();
            }
          }}>
            <DialogTrigger asChild>
              <Button onClick={() => setIsCreateDialogOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                新建SKU
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl bg-background text-foreground">
              <DialogHeader>
                <DialogTitle className="text-foreground">{editingSku ? "编辑SKU" : "新建SKU"}</DialogTitle>
                <DialogDescription className="text-muted-foreground">
                  填写SKU的标准化信息，所有字段都是必填的
                </DialogDescription>
              </DialogHeader>
              <Form {...form}>
                <form onSubmit={form.handleSubmit(editingSku ? handleUpdate : handleCreate)} className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="productType"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-foreground">商品类型</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="选择商品类型" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="千张">千张</SelectItem>
                              <SelectItem value="千张结">千张结</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="productForm"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-foreground">产品形态</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="选择产品形态" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="鲜">鲜（冷藏）</SelectItem>
                              <SelectItem value="偏干">偏干（豆腐皮）</SelectItem>
                              <SelectItem value="其他">其他（油炸）</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="storageMethod"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-foreground">保存方式</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="选择保存方式" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="冷藏">冷藏</SelectItem>
                              <SelectItem value="冷冻">冷冻</SelectItem>
                              <SelectItem value="常温">常温</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="packaging"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-foreground">包装形式</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="选择包装形式" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="散装">散装</SelectItem>
                              <SelectItem value="真空">真空</SelectItem>
                              <SelectItem value="袋装">袋装</SelectItem>
                              <SelectItem value="盒装">盒装</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="netWeightG"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-foreground">净含量（克）</FormLabel>
                          <FormControl>
                            <Input type="number" placeholder="500" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-foreground">描述（可选）</FormLabel>
                        <FormControl>
                          <Textarea placeholder="输入SKU的补充说明..." {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <DialogFooter>
                    <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
                      {editingSku ? "更新" : "创建"}
                    </Button>
                  </DialogFooter>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-foreground">SKU列表</CardTitle>
            <CardDescription className="text-muted-foreground">
              当前系统中的所有标准化SKU
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <p className="text-muted-foreground">加载中...</p>
            ) : !skus || skus.length === 0 ? (
              <p className="text-muted-foreground">暂无SKU数据，点击右上角"新建SKU"开始添加</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-foreground">ID</TableHead>
                    <TableHead className="text-foreground">商品类型</TableHead>
                    <TableHead className="text-foreground">产品形态</TableHead>
                    <TableHead className="text-foreground">保存方式</TableHead>
                    <TableHead className="text-foreground">包装形式</TableHead>
                    <TableHead className="text-foreground">净含量（克）</TableHead>
                    <TableHead className="text-foreground">描述</TableHead>
                    <TableHead className="text-right text-foreground">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {skus.map((sku) => (
                    <TableRow key={sku.id}>
                      <TableCell className="text-foreground">{sku.id}</TableCell>
                      <TableCell className="text-foreground">{sku.productType}</TableCell>
                      <TableCell className="text-foreground">{sku.productForm}</TableCell>
                      <TableCell className="text-foreground">{sku.storageMethod}</TableCell>
                      <TableCell className="text-foreground">{sku.packaging}</TableCell>
                      <TableCell className="text-foreground">{sku.netWeightG}g</TableCell>
                      <TableCell className="text-muted-foreground">{sku.description || "-"}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleEdit(sku)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDelete(sku.id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
