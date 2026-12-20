import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Input } from "@/components/ui/input.jsx";
import { Button } from "@/components/ui/button.jsx";
import { authRequest, request } from "./auth.api.js";
import { useAuth } from "./AuthProvider.jsx";
import { profileSchema } from "../admin/user.schemas.js";
import { formatVietnamDate } from "@/lib/format.js";
import { useQuery, useMutation } from "@tanstack/react-query";
import { LoadingState } from "@/components/common/LoadingState.jsx";
import { ErrorState } from "@/components/common/ErrorState.jsx";

import { applyServerFieldErrors } from "@/lib/form-errors.js";
import { forgotSchema, loginSchema, registerSchema, resetSchema, verifySchema } from "./auth.schemas.js";

const errorsText = {
  EMAIL_NOT_VERIFIED: "Email chưa được xác thực.",
  UNAUTHORIZED: "Email hoặc mật khẩu không đúng.",
  INVALID_CODE: "Mã xác thực hoặc mật khẩu không đúng, hoặc mã đã hết hạn.",
  INVALID_RESET_TOKEN:
    "Liên kết đặt lại mật khẩu không đúng hoặc đã hết hạn. Hãy yêu cầu liên kết mới.",
  NOTIFICATION_UNAVAILABLE:
    "Không thể gửi email. Vui lòng thử lại sau.",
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
      {location.state?.passwordReset && (
        <p role="status" className="mb-4 text-sm text-emerald-700">
          Mật khẩu đã được đổi. Hãy đăng nhập bằng mật khẩu mới.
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
          <Link className="text-blue-700 underline inline-flex min-h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" to="/register">
            đăng ký lại
          </Link>{" "}
          để nhận mã mới. Tài khoản Staff, Manager, Admin liên hệ Admin để được hỗ trợ.
        </p>
      )}
      <p className="mt-5 text-sm text-slate-600">
        {mode === "login" ? (
          <>
            Chưa có tài khoản?{" "}
            <Link className="text-blue-700 underline inline-flex min-h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" to="/register">
              Đăng ký
            </Link>{" "}
            ·{" "}
            <Link className="text-blue-700 underline inline-flex min-h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" to="/verify-email">
              Xác thực email
            </Link>{" "}
            ·{" "}
            <Link className="text-blue-700 underline inline-flex min-h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" to="/forgot-password">
              Quên mật khẩu?
            </Link>
          </>
        ) : (
          <>
            Đã có tài khoản?{" "}
            <Link className="text-blue-700 underline inline-flex min-h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" to="/login">
              Đăng nhập
            </Link>
          </>
        )}
      </p>
    </Shell>
  );
}
export function ForgotPasswordPage() {
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(forgotSchema), defaultValues: { email: "" } });
  const submit = handleSubmit(async (values) => {
    setError(null);
    try {
      await authRequest("/auth/forgot-password", { email: values.email });
      setSent(true);
    } catch (e) {
      setError(e);
    }
  });
  return (
    <Shell title="Quên mật khẩu">
      {sent ? (
        <p role="status" className="text-sm text-emerald-700">
          Nếu email này dùng được, chúng tôi đã gửi hướng dẫn đặt lại mật khẩu.
          Liên kết có hiệu lực 30 phút và chỉ dùng một lần.
        </p>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <Message error={error} />
          <Input
            id="forgot-email"
            type="email"
            label="Email"
            autoComplete="email"
            error={errors.email?.message}
            {...register("email")}
          />
          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? "Đang xử lý…" : "Gửi hướng dẫn"}
          </Button>
        </form>
      )}
      <p className="mt-5 text-sm text-slate-600">
        <Link className="text-blue-700 underline inline-flex min-h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" to="/login">
          Quay lại đăng nhập
        </Link>
      </p>
    </Shell>
  );
}
// The token travels in the URL fragment so it never reaches a server log or a Referer header.
function tokenFromHash(hash) {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token") || "";
  return /^[A-Za-z0-9_-]{32,128}$/.test(token) ? token : "";
}
export function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { hash, key, pathname, search, state } = location;
  const [capturedLink, setCapturedLink] = useState(null);
  // Keep the token in memory for the history entry whose fragment we removed.
  const savedToken = capturedLink && capturedLink.key === state?.resetLinkKey ? capturedLink.token : "";
  const token = hash ? tokenFromHash(hash) : savedToken;
  const [error, setError] = useState(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(resetSchema), defaultValues: { password: "", confirm: "" } });
  useEffect(() => {
    if (hash) {
      setCapturedLink({ key, token: tokenFromHash(hash) });
      setError(null);
      navigate({ pathname, search, hash: "" }, { replace: true, state: { resetLinkKey: key } });
    }
  }, [hash, key, pathname, search, navigate]);
  const submit = handleSubmit(async (values) => {
    setError(null);
    try {
      await authRequest("/auth/reset-password", { token, password: values.password });
      navigate("/login", { replace: true, state: { passwordReset: true } });
    } catch (e) {
      setError(e);
    }
  });
  return (
    <Shell title="Đặt lại mật khẩu">
      {!token ? (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          Liên kết đặt lại mật khẩu không hợp lệ.{" "}
          <Link className="underline" to="/forgot-password">
            Yêu cầu liên kết mới
          </Link>
        </p>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <Message error={error} />
          <Input
            id="reset-password"
            type="password"
            label="Mật khẩu mới"
            autoComplete="new-password"
            error={errors.password?.message}
            {...register("password")}
          />
          <Input
            id="reset-confirm"
            type="password"
            label="Nhập lại mật khẩu mới"
            autoComplete="new-password"
            error={errors.confirm?.message}
            {...register("confirm")}
          />
          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? "Đang xử lý…" : "Đổi mật khẩu"}
          </Button>
        </form>
      )}
    </Shell>
  );
}
export function ProfilePage() {
  const { token, user, updateContact } = useAuth();
  const [editing, setEditing] = useState(false);
  const query = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: () => request("/users/me", { token }),
    enabled: !!token,
  });
  const save = useMutation({
    mutationFn: body => request("/users/me", { method: "PATCH", token, body }),
    onSuccess: profile => {
      updateContact(profile);
      setEditing(false);
      query.refetch();
    },
  });
  const form = useForm({ resolver: zodResolver(profileSchema) });
  const profile = query.data;
  const optional = { setValueAs: value => value?.trim() || null };
  return (
    <Shell title="Hồ sơ tài khoản">
      {user?.role === "customer" && (
        <Link to="/account/bookings" className="mb-4 text-sm font-medium text-blue-700 underline inline-flex min-h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
          Lịch sử đặt vé
        </Link>
      )}
      {query.isError ? (
        <ErrorState message={query.error?.message} onRetry={query.refetch} />
      ) : !query.data ? (
        <LoadingState message="Đang tải hồ sơ…" />
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-3 border-b border-slate-200 pb-5">
            <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-full bg-blue-100 text-xl font-bold text-blue-900">
              {(profile.fullName || profile.email)?.slice(0, 1).toLocaleUpperCase("vi")}
            </span>
            <div className="min-w-0 wrap-anywhere">
              <h2 className="font-bold">{profile.fullName || "Tài khoản CineNova"}</h2>
              <p className="text-sm text-slate-700">{profile.email}</p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm [&_dt]:text-slate-600 [&_dd]:font-semibold">
            <div><dt>Xác thực email</dt><dd>{profile.emailVerified ? "Đã xác thực" : "Chưa xác thực"}</dd></div>
            <div><dt>Vai trò</dt><dd>{{ customer: "Khách hàng", staff: "Nhân viên", manager: "Quản lý", admin: "Quản trị viên" }[profile.role]}</dd></div>
            <div><dt>Số điện thoại</dt><dd>{profile.phone || "Chưa cập nhật"}</dd></div>
            {profile.createdAt && <div><dt>Ngày tham gia</dt><dd>{formatVietnamDate(profile.createdAt)}</dd></div>}
          </dl>
          {editing ? (
            <form className="space-y-4" noValidate onSubmit={form.handleSubmit(values => save.mutate(values))}>
              <Input id="profile-name" label="Họ và tên" autoComplete="name" error={form.formState.errors.fullName?.message} {...form.register("fullName", optional)} />
              <Input id="profile-phone" label="Số điện thoại" type="tel" autoComplete="tel" error={form.formState.errors.phone?.message} {...form.register("phone", optional)} />
              <Message error={save.error} />
              <div className="flex gap-3">
                <Button type="submit" disabled={save.isPending}>{save.isPending ? "Đang lưu…" : "Lưu thay đổi"}</Button>
                <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setEditing(false)}>Hủy</Button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              {save.isSuccess && <p role="status" className="text-sm text-emerald-800">Đã cập nhật hồ sơ.</p>}
              <Button type="button" onClick={() => {
                save.reset();
                form.reset({ fullName: profile.fullName || "", phone: profile.phone || "" });
                setEditing(true);
              }}>Chỉnh sửa hồ sơ</Button>
            </div>
          )}
          <Link to="/forgot-password" className="text-sm font-semibold text-blue-800 underline inline-flex min-h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">Đổi mật khẩu qua email</Link>
        </div>
      )}
    </Shell>
  );
}
