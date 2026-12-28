"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useMutation } from "@tanstack/react-query";
// import { useAuthStore } from "@/store/useAuthStore";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useState } from "react";
import { Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck } from "lucide-react";

// "Failed to fetch" means the server could not be reached at all.
const friendlyError = (error: Error) =>
  error.message === "Failed to fetch"
    ? "Can't reach the server. Check your connection and try again."
    : error.message;

// ✅ Zod Schema
const formSchema = z
  .object({
    email: z.string().email({
      message: "Please enter a valid email address.",
    }),
    password: z.string().min(6, {
      message: "Password must be at least 6 characters.",
    }),
  })
  .required();

// ✅ API call function
async function loginUser(values: z.infer<typeof formSchema>) {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(values),
  });

  if (!res.ok) {
    const errorData = await res.json();
    throw new Error(errorData.message || "Login failed");
  }

  return res.json();
}

export default function LoginPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const setAuth = useAdminAuthStore((s) => s.setAuth);
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const mutation = useMutation({
    mutationFn: loginUser,
    onSuccess: (data) => {
      toast.success("Admin Login successful!");
      // 👉 Redirect or reset form here
      const accessToken = data.accessToken;
      setAuth(accessToken, data.role, data.permissions);
      form.reset();

      // Find the first available permission if dashboard is not allowed
      let targetPath = "/admin";
      if (data.role === "staff") {
        if (data.permissions.includes("attendance")) {
          targetPath = "/admin/attendance";
        } else if (!data.permissions.includes("dashboard")) {
          // Simple mapping of some common permissions to their routes
          const permissionMap: Record<string, string> = {
            "invoice": "/admin/invoices",
            "enquiry": "/admin/enquiry",
            "bookings": "/admin/bookings",
            "visa-application": "/admin/visa-applications",
            "holidays": "/admin/holidays",
          };
          
          const firstPerm = data.permissions.find((p: string) => permissionMap[p]);
          if (firstPerm) {
            targetPath = permissionMap[firstPerm];
          }
        }
      }

      setTimeout(() => {
        router.replace(targetPath);
      }, 2000);
    },
    onError: (error) => {
      console.error("Registration failed:", error);
      toast.error(friendlyError(error));
      form.reset();
    },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    mutation.mutate(values);
  }

  return (
    <div className="fixed inset-0 z-40 flex overflow-y-auto bg-slate-50">
      {/* Brand panel (desktop) */}
      <div className="relative hidden min-h-full w-[44%] shrink-0 overflow-hidden bg-gradient-to-br from-[#FE5300] via-[#f2621a] to-[#c93f00] lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-black/10" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <div className="relative self-start rounded-xl bg-white px-4 py-2.5 shadow-sm">
          <img src="/logo.svg" alt="Musafir Baba" className="h-9 w-auto" />
        </div>
        <div className="relative max-w-md">
          <p className="text-[12px] font-semibold uppercase tracking-[0.2em] text-white/70">Admin portal</p>
          <h2 className="mt-3 text-3xl font-bold leading-tight text-white">
            Manage bookings, payments and travellers in one place.
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/80">
            For the Musafir Baba team. Staff accounts and access are set up by an admin.
          </p>
        </div>
        <p className="relative text-[12px] text-white/60">© {new Date().getFullYear()} Musafirbaba Travels Pvt. Ltd.</p>
      </div>

      {/* Sign-in form */}
      <div className="flex min-h-full flex-1 items-center justify-center px-5 py-10">
        <div className="w-full max-w-[400px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="Musafir Baba" className="mb-8 h-10 w-auto lg:hidden" />

          <div className="mb-8">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Sign in</h1>
            <p className="mt-1.5 text-sm text-slate-500">Use the work email and password your admin gave you.</p>
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5" noValidate>
              {/* Email */}
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[13px] font-semibold text-slate-700">Work email</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <Input
                          type="email"
                          autoComplete="username"
                          autoFocus
                          placeholder="name@musafirbaba.com"
                          className="h-11 bg-white pl-10"
                          {...field}
                        />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Password */}
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[13px] font-semibold text-slate-700">Password</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <Input
                          type={showPassword ? "text" : "password"}
                          autoComplete="current-password"
                          placeholder="Enter your password"
                          className="h-11 bg-white pl-10 pr-11"
                          {...field}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {mutation.isError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] font-medium text-red-700">
                  {friendlyError(mutation.error)}
                </div>
              )}
              {mutation.isSuccess && (
                <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[13px] font-medium text-emerald-700">
                  Signed in. Taking you to the portal…
                </div>
              )}

              <Button
                type="submit"
                className="h-11 w-full bg-[#FE5300] text-[15px] font-semibold text-white hover:bg-[#e24a00]"
                disabled={mutation.isPending || mutation.isSuccess}
              >
                {mutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Signing in…
                  </>
                ) : (
                  "Sign in"
                )}
              </Button>
            </form>
          </Form>

          <div className="mt-8 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-[12px] leading-relaxed text-slate-500">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <p>
              Staff access only. Forgot your password or need an account? Ask an admin to reset it or set one up for you.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
