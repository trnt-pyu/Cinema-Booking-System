import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Input } from "@/components/ui/input.jsx";
import { Button } from "@/components/ui/button.jsx";
import { Select } from "@/components/ui/select.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { cinemaApi } from "./cinema.api.js";
import { adminCinemaKeys, cinemaLookupKeys, invalidateCinemaQueries } from "./cinema.keys.js";
import { Dialog, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog.jsx";
import { LoadingState } from "@/components/common/LoadingState.jsx";
import { ErrorState } from "@/components/common/ErrorState.jsx";
import { EmptyState } from "@/components/common/EmptyState.jsx";

import { applyServerFieldErrors } from "@/lib/form-errors.js";
import { cinemaSchema, roomSchema, seatSchema, seatCountSchema } from "./cinema.schemas.js";

function Notice({ error }) {
  return error ? (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
      {error.message}
    </p>
  ) : null;
}
function QueryState({ query, children }) {
  if (query.isLoading) return <LoadingState />;
  if (query.isError)
    return (
      <ErrorState message={query.error?.message} onRetry={query.refetch} />
    );
  return children;
}
function EntryForm({ type, initial, onSave, busy, onCancel }) {
  const schema = type === "cinema" ? cinemaSchema : roomSchema;
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: initial || { name: "", address: "" },
  });
  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        try {
          await onSave(values);
          if (!initial) reset();
        } catch (error) {
          applyServerFieldErrors(error, Object.keys(schema.shape), setError);
        }
      })}
      noValidate
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
    >
      <h2 className="text-lg font-semibold">
        {initial ? "Chỉnh sửa" : "Thêm mới"}{" "}
        {type === "cinema" ? "cụm rạp" : "phòng chiếu"}
      </h2>
      <Input
        id={`${type}-name`}
        label="Tên"
        error={errors.name?.message}
        {...register("name")}
      />
      {type === "cinema" && (
        <Input
          id="cinema-address"
          label="Địa chỉ"
          error={errors.address?.message}
          {...register("address")}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Đang lưu…" : "Lưu"}
        </Button>
        {initial && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Hủy chỉnh sửa
          </Button>
        )}
      </div>
    </form>
  );
}
function ConfirmDelete({ item, onClose, onConfirm }) {
  return (
    <Dialog open={!!item} onClose={onClose}>
      <DialogTitle>Xác nhận xóa</DialogTitle>
      <DialogDescription className="mt-4">Bạn có chắc muốn xóa {item?.name}? Thao tác này không thể hoàn tác.</DialogDescription>
      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>
          Hủy
        </Button>
        <Button variant="destructive" onClick={onConfirm}>
          Xóa
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
function ActionButtons({ onEdit, onDelete }) {
  return (
    <div className="flex gap-2">
      <Button type="button" variant="secondary" size="sm" onClick={onEdit}>
        Sửa
      </Button>
      <Button type="button" variant="destructive" size="sm" onClick={onDelete}>
        Xóa
      </Button>
    </div>
  );
}
export function AdminCinemasPage() {
  const { token } = useAuth();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const query = useQuery({
    queryKey: adminCinemaKeys.list({ page, limit: 10, q: "" }),
    queryFn: () => cinemaApi.cinemas(page),
  });
  const mutation = useMutation({
    mutationFn: ({ action, id, payload }) =>
      action === "delete"
        ? cinemaApi.removeCinema(id, token)
        : cinemaApi.saveCinema(id, payload, token),
    onSuccess: (_data, variables) => {
      if (
        variables.action === "delete" &&
        page > 1 &&
        query.data?.data?.length === 1
      )
        setPage(page - 1);
      setEditing(null);
      invalidateCinemaQueries(client, cinemaLookupKeys.cinemas);
      void client.invalidateQueries({ queryKey: ["cinemas-all"], exact: true });
      void client.invalidateQueries({ queryKey: ["admin-users-cinemas"], exact: true });
    },
  });
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold">Quản lý cụm rạp</h1>
        <p className="text-sm text-slate-600">
          Thêm, sửa và quản lý các cụm rạp.
        </p>
      </header>
      <ConfirmDelete
        item={deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          mutation.mutate({ action: "delete", id: deleting.id });
          setDeleting(null);
        }}
      />
      <Notice error={mutation.error} />
      <EntryForm
        key={editing?.id || "new"}
        type="cinema"
        initial={editing}
        busy={mutation.isPending}
        onCancel={() => {
          mutation.reset();
          setEditing(null);
        }}
        onSave={(payload) => mutation.mutateAsync({ id: editing?.id, payload })}
      />
      <QueryState query={query}>
        <div className="space-y-3">
          {query.data?.data?.length ? (
            query.data.data.map((item) => (
              <article
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4"
              >
                <div>
                  <h2 className="font-semibold">{item.name}</h2>
                  <p className="text-sm text-slate-600">{item.address}</p>
                  <Link
                    className="text-sm text-blue-700 underline inline-flex min-h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                    to={`/admin/rooms?cinemaId=${item.id}&page=${page}`}
                  >
                    Quản lý phòng
                  </Link>
                </div>
                <ActionButtons
                  onEdit={() => {
                    mutation.reset();
                    setEditing(item);
                  }}
                  onDelete={() => {
                    mutation.reset();
                    setDeleting(item);
                  }}
                />
              </article>
            ))
          ) : (
            <EmptyState
              title="Chưa có cụm rạp"
              description="Hãy thêm cụm rạp mới."
            />
          )}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Trước
          </Button>
          <span>Trang {page}</span>
          <Button
            type="button"
            variant="secondary"
            disabled={page >= (query.data?.pagination?.totalPages || 1)}
            onClick={() => setPage(page + 1)}
          >
            Tiếp
          </Button>
        </div>
      </QueryState>
    </div>
  );
}
function SeatEditor({ roomId, roomName, initial }) {
  const { token } = useAuth();
  const client = useQueryClient();
  const [seats, setSeats] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: () =>
      cinemaApi.saveSeats(
        roomId,
        seats.map((s) => ({
          id: s.id,
          rowLabel: s.rowLabel.trim(),
          seatNumber: Number(s.seatNumber),
          seatType: s.seatType,
          ...(s.couplePairId ? { couplePairId: s.couplePairId } : {}),
        })),
        token,
      ),
    onSuccess: () => {
      setError("");
      void client.invalidateQueries({ queryKey: adminCinemaKeys.seats(roomId) });
    },
  });
  const add = (pair) => {
    const next =
      Math.max(0, ...seats.map((s) => Number(s.seatNumber) || 0)) + 1;
    const a = window.crypto.randomUUID();
    const b = pair ? window.crypto.randomUUID() : null;
    const first = {
      id: a,
      rowLabel: "A",
      seatNumber: next,
      seatType: pair ? "couple" : "standard",
      couplePairId: b,
    };
    setSeats([
      ...seats,
      first,
      ...(pair
        ? [
            {
              id: b,
              rowLabel: "A",
              seatNumber: next + 1,
              seatType: "couple",
              couplePairId: a,
            },
          ]
        : []),
    ]);
  };
  const update = (id, patch) =>
    setSeats(
      seats.map((seat) => (seat.id === id ? { ...seat, ...patch } : seat)),
    );
  const remove = (seat) =>
    setSeats(
      seats.filter((s) => s.id !== seat.id && s.id !== seat.couplePairId),
    );
  const save = () => {
    if (mutation.isPending) return;
    const keys = new Set();
    for (const s of seats) {
      const number = Number(s.seatNumber);
      const row = s.rowLabel.trim();
      const key = `${row}:${number}`;
      if (
        !seatSchema.shape.rowLabel.safeParse(row).success ||
        !seatSchema.shape.seatNumber.safeParse(number).success ||
        keys.has(key)
      ) {
        setError("Kiểm tra hàng ghế và số ghế hợp lệ, không trùng nhau.");
        return;
      }
      keys.add(key);
      if (
        s.seatType === "couple" &&
        (!s.couplePairId ||
          !seats.some(
            (p) =>
              p.id === s.couplePairId &&
              p.seatType === "couple" &&
              p.couplePairId === s.id,
          ))
      ) {
        setError(
          "Ghế đôi cần được ghép thành cặp. Hãy xóa và tạo lại cặp chưa hợp lệ.",
        );
        return;
      }
    }
    if (!seatCountSchema.safeParse(seats).success) {
      setError("Sơ đồ cần từ 1 đến 500 ghế.");
      return;
    }
    setError("");
    if (initial.length || mutation.isSuccess) setConfirming(true);
    else mutation.mutate();
  };
  return (
    <section className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="text-lg font-semibold">Sơ đồ ghế</h2>
      <Dialog open={confirming} onClose={() => setConfirming(false)}>
        <DialogTitle>Xác nhận thay sơ đồ ghế</DialogTitle>
        <DialogDescription className="mt-4">
          Sơ đồ ghế hiện tại của {roomName} sẽ bị thay thế. Các ghế đã bỏ khỏi
          sơ đồ sẽ bị xóa. Thao tác này không thể hoàn tác.
        </DialogDescription>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setConfirming(false)}>Hủy</Button>
          <Button variant="destructive" onClick={() => {
            setConfirming(false);
            mutation.mutate();
          }}>
            Thay sơ đồ
          </Button>
        </DialogFooter>
      </Dialog>
      <p className="text-sm text-slate-600">
        Ghế đôi được tạo và xóa theo cặp. Sơ đồ không thể thay khi phòng đã có
        lịch chiếu.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <Notice error={mutation.error} />
      {mutation.isSuccess && (
        <p role="status" className="text-sm text-emerald-700">
          Đã lưu sơ đồ ghế.
        </p>
      )}
      <div className="space-y-3">
        {seats.length ? (
          seats.map((seat, index) => (
            <div
              key={seat.id}
              className="grid grid-cols-2 gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
            >
              <Input
                label={`Hàng ghế ${index + 1}`}
                value={seat.rowLabel}
                onChange={(e) => update(seat.id, { rowLabel: e.target.value })}
              />
              <Input
                label={`Số ghế ${index + 1}`}
                type="number"
                min="1"
                value={seat.seatNumber}
                onChange={(e) =>
                  update(seat.id, { seatNumber: e.target.value })
                }
              />
              {seat.seatType === "couple" ? (
                <p className="py-2 text-sm">
                  Ghế đôi · cặp{" "}
                  {Math.max(
                    1,
                    seats.findIndex((s) => s.id === seat.couplePairId) + 1,
                  )}
                </p>
              ) : (
                <Select
                  label={`Loại ghế ${index + 1}`}
                  value={seat.seatType}
                  onChange={(e) =>
                    update(seat.id, { seatType: e.target.value })
                  }
                >
                  <option value="standard">Thường</option>
                  <option value="vip">VIP</option>
                </Select>
              )}
              <Button
                type="button"
                variant="secondary"
                onClick={() => remove(seat)}
                aria-label={`Xóa ghế ${seat.rowLabel}${seat.seatNumber}`}
              >
                Xóa
              </Button>
            </div>
          ))
        ) : (
          <EmptyState
            title="Chưa cấu hình ghế"
            description="Hãy thêm ghế vào sơ đồ."
          />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => add(false)}>
          Thêm ghế
        </Button>
        <Button type="button" variant="secondary" onClick={() => add(true)}>
          Thêm cặp ghế đôi
        </Button>
        <Button type="button" aria-disabled={mutation.isPending} onClick={save}>
          {mutation.isPending ? "Đang lưu…" : "Lưu sơ đồ"}
        </Button>
      </div>
    </section>
  );
}
export function AdminRoomsPage() {
  const [params] = useSearchParams();
  return (
    <AdminRoomsContent
      key={`${params.get("cinemaId") || ""}:${params.get("page") || "1"}`}
    />
  );
}
function AdminRoomsContent() {
  const { token } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const cinemaId = params.get("cinemaId") || "";
  const rawPage = Number(params.get("page"));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const setCinemaId = (id) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (id) next.set("cinemaId", id);
      else next.delete("cinemaId");
      return next;
    });
  const setPage = (n) => setParams({ page: String(n) });
  const [roomId, setRoomId] = useState("");
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const cinemas = useQuery({
    queryKey: adminCinemaKeys.list({ page, limit: 10, q: "" }),
    queryFn: () => cinemaApi.cinemas(page),
  });
  const rooms = useQuery({
    queryKey: adminCinemaKeys.rooms(cinemaId),
    queryFn: () => cinemaApi.rooms(cinemaId),
    enabled: !!cinemaId,
  });
  const seats = useQuery({
    queryKey: adminCinemaKeys.seats(roomId),
    queryFn: () => cinemaApi.seats(roomId),
    enabled: !!roomId,
  });
  const mutation = useMutation({
    mutationFn: ({ action, id, payload }) =>
      action === "delete"
        ? cinemaApi.removeRoom(id, token)
        : cinemaApi.saveRoom(cinemaId, id, payload, token),
    onSuccess: () => {
      setEditing(null);
      setRoomId("");
      invalidateCinemaQueries(client, cinemaLookupKeys.rooms(cinemaId));
    },
  });
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold">Phòng chiếu & sơ đồ ghế</h1>
        <p className="text-sm text-slate-600">
          Chọn cụm rạp để quản lý phòng và ghế.
        </p>
      </header>
      <ConfirmDelete
        item={deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          mutation.mutate({ action: "delete", id: deleting.id });
          setDeleting(null);
        }}
      />
      <QueryState query={cinemas}>
        <Select
          label="Cụm rạp"
          value={cinemaId}
          onChange={(e) => {
            setCinemaId(e.target.value);
            mutation.reset();
            setRoomId("");
            setEditing(null);
          }}
        >
          <option value="">Chọn cụm rạp</option>
          {cinemas.data?.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <div className="mt-2 flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => {
              setPage(page - 1);
              setRoomId("");
              setEditing(null);
            }}
          >
            Trước
          </Button>
          <span className="text-sm">Trang {page}</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={page >= (cinemas.data?.pagination?.totalPages || 1)}
            onClick={() => {
              setPage(page + 1);
              setRoomId("");
              setEditing(null);
            }}
          >
            Tiếp
          </Button>
        </div>
      </QueryState>
      {cinemaId && (
        <>
          <Notice error={mutation.error} />
          <EntryForm
            key={editing?.id || cinemaId}
            type="room"
            initial={editing}
            busy={mutation.isPending}
            onCancel={() => {
              mutation.reset();
              setEditing(null);
            }}
            onSave={(payload) =>
              mutation.mutateAsync({ id: editing?.id, payload })
            }
          />
          <QueryState query={rooms}>
            <div className="space-y-2">
              {rooms.data?.length ? (
                rooms.data.map((room) => (
                  <article
                    key={room.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4"
                  >
                    <div>
                      <h2 className="font-semibold">{room.name}</h2>
                      <button
                        type="button"
                        className="text-sm text-blue-700 underline inline-flex min-h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                        onClick={() => setRoomId(room.id)}
                      >
                        Cấu hình ghế
                      </button>
                    </div>
                    <ActionButtons
                      onEdit={() => {
                        mutation.reset();
                        setEditing(room);
                      }}
                      onDelete={() => {
                        mutation.reset();
                        setDeleting(room);
                      }}
                    />
                  </article>
                ))
              ) : (
                <EmptyState
                  title="Chưa có phòng chiếu"
                  description="Hãy thêm phòng chiếu mới."
                />
              )}
            </div>
          </QueryState>
        </>
      )}
      {roomId && (
        <QueryState query={seats}>
          {seats.data && (
            <SeatEditor
              key={roomId}
              roomId={roomId}
              roomName={rooms.data?.find((room) => room.id === roomId)?.name}
              initial={seats.data}
            />
          )}
        </QueryState>
      )}
    </div>
  );
}
