// D1–D4: API hợp đồng được đăng ký để FE có thể tích hợp với mock data.
// Không giả lập rằng nghiệp vụ đã hoạt động.
export function notImplemented(moduleName) {
  return (_req, res) => {
    res.status(501).json({
      error: {
        code: 'NOT_IMPLEMENTED',
        message: `Module ${moduleName} chưa được triển khai (Foundation D1–D4).`,
        details: null,
      },
    });
  };
}
