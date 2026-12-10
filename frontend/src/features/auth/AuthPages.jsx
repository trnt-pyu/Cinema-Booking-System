import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Input } from "@/components/ui/input.jsx";
import { Button } from "@/components/ui/button.jsx";
import { authRequest, request } from "./auth.api.js";
import { useAuth } from "./AuthProvider.jsx";
import { useQuery } from "@tanstack/react-query";
import { LoadingState } from "@/components/common/LoadingState.jsx";
import { ErrorState } from "@/components/common/ErrorState.jsx";

import { applyServerFieldErrors } from "@/lib/form-errors.js";
import { loginSchema, registerSchema, verifySchema } from "./auth.schemas.js";

const errorsText = {
  EMAIL_NOT_VERIFIED: "Email chưa được xác thực.",
  UNAUTHORIZED: "Email hoặc mật khẩu không đúng.",
  INVALID_CODE: "Mã xác thực hoặc mật khẩu không đúng, hoặc mã đã hết hạn.",
  NOTIFICATION_UNAVAILABLE:
    "Không thể gửi email xác thực. Vui lòng thử lại sau.",
};
const authFieldMessages = {
  "Email must be at most 254 characters": "Email không được dài quá 254 ký tự.",
  "Invalid email format": "Email không hợp lệ.",
  "Password must be at most 128 characters": "Mật khẩu không được dài quá 128 ký tự.",
  "Password must be at least 8 characters": "Mật khẩu cần ít nhất 8 ký tự.",
  "Password must contain at least 1 uppercase, 1 lowercase, and 1 digit": "Cần chữ hoa, chữ thường và chữ số.",
  "Password is required": "Vui lòng nhập mật khẩu.",
  "Verification code must be 6 digits": "Mã xác thực gồm 6 chữ số.",
};
function Shell({ title, children }) {
  return (
    <section className="mx-auto my-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <h1 className="mb-6 text-2xl font-bold text-slate-900">{title}</h1>
      {children}
    </section>
  );
}
function Message({ error }) {
  return error ? (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
      {errorsText[error.code] || error.message || "Không thể kết nối dịch vụ."}
    </p>
  ) : null;
}
export function AuthForm({ mode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const auth = useAuth();
  const [error, setError] = useState(null);
  const schema =
    mode === "register"
      ? registerSchema
      : mode === "verify"
        ? verifySchema
        : loginSchema;
  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      email: location.state?.email || "",
      password: "",
      code: "",
    },
  });
  const submit = handleSubmit(async (values) => {
    setError(null);
    try {
      if (mode === "login") {
        await auth.login(values.email, values.password);
        const from = location.state?.from;
        navigate(
          typeof from === "string" &&
            from.startsWith("/") &&
            !from.startsWith("//") &&
            !from.includes("\\")
            ? from
            : "/profile",
          { replace: true },
        );
      } else if (mode === "register") {
        await authRequest("/auth/register", {
          email: values.email,
          password: values.password,
        });
        navigate("/verify-email", {
          state: { email: values.email, registered: true },
        });
      } else {
        await authRequest("/auth/verify-email", {
          email: values.email,
          code: values.code,
          password: values.password,
        });
        navigate("/login", { state: { email: values.email, verified: true } });
      }
    } catch (e) {
      applyServerFieldErrors(e, Object.keys(schema.shape), setFieldError, authFieldMessages);
      setError(e);
    }
  });
  const title =
    mode === "register"
      ? "Tạo tài khoản"
      : mode === "verify"
        ? "Xác thực email"
        : "Đăng nhập";
  return (
    <Shell title={title}>
      {location.state?.logoutError && (
        <p role="alert" className="mb-4 text-sm text-red-700">
          Không thể thu hồi phiên trên máy chủ. Phiên cục bộ đã kết thúc.
        </p>
      )}
      {location.state?.registered && (
        <p role="status" className="mb-4 text-sm text-emerald-700">
          Chúng tôi đã gửi email hướng dẫn tiếp theo. Để xác thực email, hãy nhập mã trong email và mật khẩu bạn vừa chọn. Nếu email đã có tài khoản, hãy <Link className="underline" to="/login">đăng nhập</Link>.
        </p>
      )}
      {location.state?.verified && (
        <p role="status" className="mb-4 text-sm text-emerald-700">
          Email đã được xác thực. Bạn có thể đăng nhập.
        </p>
      )}
      <form onSubmit={submit} noValidate className="space-y-4">
        <Message error={error} />
        <Input
          id="auth-email"
          type="email"
          label="Email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />
        {mode === "verify" && (
          <Input
            id="auth-code"
            label="Mã xác thực"
            inputMode="numeric"
            autoComplete="one-time-code"
            error={errors.code?.message}
            {...register("code")}
          />
        )}
        <Input
          id="auth-password"
          type="password"
          label="Mật khẩu"
          autoComplete={
            mode === "register" ? "new-password" : "current-password"
          }
          error={errors.password?.message}
          {...register("password")}
        />
        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? "Đang xử lý…" : title}
        </Button>
      </form>
      {mode === "verify" && (
        <p className="mt-4 text-sm text-slate-600">
          Không xác thực được? Khách hàng hãy{" "}
          <Link className="text-blue-700 underline" to="/register">
            đăng ký lại
          </Link>{" "}
          để nhận mã mới. Tài khoản Staff, Manager, Admin liên hệ Admin để được hỗ trợ.
        </p>
      )}
      <p className="mt-5 text-sm text-slate-600">
        {mode === "login" ? (
          <>
            Chưa có tài khoản?{" "}
            <Link className="text-blue-700 underline" to="/register">
              Đăng ký
            </Link>{" "}
            ·{" "}
            <Link className="text-blue-700 underline" to="/verify-email">
              Xác thực email
            </Link>
          </>
        ) : (
          <>
            Đã có tài khoản?{" "}
            <Link className="text-blue-700 underline" to="/login">
              Đăng nhập
            </Link>
          </>
        )}
      </p>
    </Shell>
  );
}
export function ProfilePage() {
  const { token, user } = useAuth();
  const query = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: () => request("/users/me", { token }),
    enabled: !!token,
  });
  return (
    <Shell title="Hồ sơ tài khoản">
      {user?.role === "customer" && (
        <Link to="/account/bookings" className="mb-4 inline-block text-sm font-medium text-blue-700 underline">
          Lịch sử đặt vé
        </Link>
      )}
      {query.isError ? (
        <ErrorState message={query.error?.message} onRetry={query.refetch} />
      ) : !query.data ? (
        <LoadingState message="Đang tải hồ sơ…" />
      ) : (
        <dl className="space-y-3 text-sm">
          <div>
            <dt className="text-slate-500">Email</dt>
            <dd>{query.data.email}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Vai trò</dt>
            <dd>{query.data.role}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Xác thực email</dt>
            <dd>
              {query.data.emailVerified ? "Đã xác thực" : "Chưa xác thực"}
            </dd>
          </div>
        </dl>
      )}
    </Shell>
  );
}
