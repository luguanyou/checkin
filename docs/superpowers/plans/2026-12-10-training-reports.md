# 实训报告收取与导出实施计划

> 执行方式：使用 executing-plans 在当前会话逐项实施。每个复选框代表一项可验证的工作。

**目标**　学生在课程班级内提交多页报告，教师核对名单并导出可以按学生、任务和页序处理的 JPEG 照片。

**架构**　使用现有登录身份、课程归属和选课记录。按页存储照片，沿用教学附件使用的 MySQL 二进制字段。任务、当前提交和照片在同一数据库内，借助事务保证换页、结束收取与导出的一致性。

**技术栈**　FastAPI、SQLAlchemy、Alembic、MySQL、Pillow、Python zipfile、React、TypeScript、TanStack Query、pytest、Vitest。

依据：[已确认的设计](../specs/2026-12-10-training-report-design.md)。

## 1. 数据表与升级

- [ ] 在 `api/tests/test_migrations.py` 增加从 0009 升级到 head、回退至 0009 的断言。先在独立测试库跑一次现有迁移测试记录基线。现有 EXPECTED_TABLES 早于 0009，应按实际迁移补齐，保留精确表集合断言。
- [ ] 在 `api/src/attendance_api/models/training_reports.py` 定义以下三表，在 `models/__init__.py` 注册。新建 `api/migrations/versions/0010_training_reports.py`，父版本为 0009，降级按页、提交、任务的顺序删表。

| 表 | 字段 | 完整性约束 |
| --- | --- | --- |
| report_tasks | id、class_id、title、preset_key、status、created_at | class_id 关联 class_groups，(class_id, preset_key) 唯一；自定义任务的 preset_key 为 NULL |
| report_submissions | id、task_id、enrollment_id、version、submitted_at | (task_id, enrollment_id) 唯一，version 从 1 起 |
| report_pages | id、submission_id、position、jpeg | (submission_id, position) 唯一，position 从 1 起；jpeg 为延迟加载的 MEDIUMBLOB |

- [ ] 所有从属外键使用 ON DELETE CASCADE。提交时从当前任务班级获取 enrollment。迁移测试覆盖已有班级升级、删除班级后照片清理，并验证同一学生在其他班级的报告仍在。

## 2. 任务与权限

- [ ] 在 `api/tests/test_training_report_tasks.py` 复用 `test_portal.py` 的 portal_context 与 portal_client。先写用例验证重复创建预设、一次发布、草稿隔离、其他班级教师访问和学生越权。
- [ ] 新建 `api/src/attendance_api/modules/training_reports/router.py`、同目录 `__init__.py` 及 `api/src/attendance_api/schemas/training_reports.py`，在 `api/src/attendance_api/main.py` 注册路由。教师使用 require_teacher 和 get_owned_class_group，学生使用 require_student 和 get_enrolled_class。沿用 portal 的 no_cache 与强制改密依赖。
- [ ] 落实下表接口。教师写入时检查班级和课程为 ACTIVE；查询具体资源时将班级 ID 放入过滤条件。归档班级允许任课教师查阅与导出。

| 身份及路径前缀（相对 /api/v1） | 方法及子路径 | 结果 |
| --- | --- | --- |
| 教师 /classes/{class_id}/reports | GET、POST 根路径 | 查询全部任务；按 title 创建草稿 |
| 同上 | POST /preset | 事务内锁定班级行，按固定键补齐四个草稿，重复请求保留原任务和状态 |
| 同上 | POST /publish | 接收 task_ids，在同一事务核验全部任务属于本班后发布；一个 ID 即单项发布 |
| 同上 | POST /{task_id}/close | 锁定任务后将 OPEN 改为 CLOSED |
| 学生 /student/classes/{class_id}/reports | GET 根路径 | 返回 OPEN、CLOSED 任务及本人已交时间、版本、页数 |

- [ ] 固定键使用 practice_1、practice_2、practice_3、final，标题依次为实训一、实训二、实训三、期末综合实训报告。状态只允许 DRAFT → OPEN → CLOSED。重复发布已开放任务、重复关闭已结束任务返回当前结果；发布已结束任务返回 409。运行任务测试直至通过。

## 3. 提交、替换与查看

- [ ] 在 `api/tests/test_training_report_submissions.py` 创建三张颜色不同的测试图片，覆盖新交、只换中间页、删除或移动原页、追加损坏图片、两次基于同一版本修改、关闭后提交、引用他人页 ID。损坏图片后再次读取，页 ID、版本和提交时间应与操作前相同。
- [ ] 在 `api/pyproject.toml` 添加 Pillow，更新 `api/uv.lock`。新建模块内 `images.py`，按实际图片解码，使用 ImageOps.exif_transpose 校正方向，将透明背景合成到白底再转 RGB，保存 JPEG。给 JPEG、PNG、WebP 和不能解码的文件分别写测试。新增格式在上传控件中与实际解码能力保持一致。
- [ ] 在模块内 `submissions.py` 实现学生 GET、PUT `/{task_id}/submission`，前缀同学生任务列表。GET 返回 version、submitted_at 和按 position 排序的页 ID。首次无报告返回 version=0 及空页数组。PUT 接收 multipart，manifest 指定预期版本与新版的完整页序，files 是本次新增的二进制文件。以下表示保留旧页并追加一张新照片。

```json
{"version": 1, "pages": [{"page_id": "原第2页ID"}, {"file_index": 0}]}
```

- [ ] 请求必须至少有一页。拒绝重复引用、找不到的旧页、越界下标和未引用文件。设定可配置的单页字节数、整次上传字节数、像素数和总页数上限，以实际读取量检查。先在临时文件内逐张完成解码，最后开启短写事务，锁定任务并重新核对收取状态、有效学籍和提交版本。版本不符返回 409，提示刷新后重试。
- [ ] 在同一事务内删除移除的页，把保留页移至超过现有和新页数的临时位置后 flush，再按 manifest 重排、写入新增页、更新 version 与 submitted_at。异常回滚并清理临时文件。结束收取与提交按相同顺序获取任务锁。
- [ ] 教师 GET `/{task_id}/roster` 从 ACTIVE Enrollment 联 Student，再按 task_id 左联提交，仅查询元数据。返回应交、已交、未交人数及学生记录；读取详情和单页时拼接任务与班级条件。学生单页接口额外限定本人 enrollment。前端通过带身份验证的 ApiClient.download 获取 image/jpeg。

## 4. 两种 ZIP 下载

- [ ] 新建 `api/tests/test_training_report_exports.py`，构造两个学生、两个任务和一个未交学生，断言 namelist() 包含下列精确成员；用 Pillow 打开归档内图片核对 format、方向和像素颜色。另测中文、同名任务、清洗后重名、超两位页码与空导出。

```python
assert "网络服务器配置与管理/26级计算机网络技术1班/A261301_学生甲/实训一/01.jpg" in archive.namelist()
```

- [ ] 模块内新建 `archive.py`，提供教师 GET `/classes/{class_id}/reports/export.zip`，可选 task_id。先鉴权并校验任务归属，按当前班级有效名单和已交报告选页，单任务与整班复用查询。任务列表、学生目录映射和页数据使用同一数据库一致性快照读取；名称消歧基于全班任务全集，保证两种下载范围产生相同路径。
- [ ] 对每个目录组件清洗分隔符、控制字符、保留设备名、结尾点和空格，限制长度；对大小写折叠后冲突的名称追加稳定 ID 并检查最终唯一性。遍历每份报告的页，以 `f"{position:0{max(2, len(str(page_count)))}d}.jpg"` 命名。
- [ ] 按页将 JPEG 写入磁盘临时 ZIP（ZIP_STORED），结束读事务后发送，失败和响应结束时清理。没有可导出报告时返回可识别的业务错误。验证教师下载中文文件名、跨班拒绝、导出的同时学生换页时同一报告无混版。

## 5. 学生端与教师端

- [ ] 新建 `src/api/training-report-types.ts` 和 `src/api/training-reports.ts`，复用现有 ApiClient.request 提交 JSON 或 FormData，复用 download 读取图片及 ZIP。React Query 键纳入用户、班级、任务，教师只在打开学生详情时加载照片。
- [ ] 新建 `src/features/training-reports/StudentReports.tsx` 和 `ReportPhotoEditor.tsx`，在 `src/features/portal/StudentPortalPage.tsx` 接入。相册多选与手机拍照分别提供入口；草稿页保留来源（原页 ID 或本地 File）。缩略图可前移、后移、删除和替换。提交期间显示忙碌状态，失败保留编辑内容，成功后刷新版本与页数；组件切换时释放对象 URL。
- [ ] 新建 `src/features/training-reports/TeacherReportsPage.tsx` 与 `SubmissionRoster.tsx`，在 `src/app/router.tsx` 添加 `classes/:classId/reports`，在 `src/features/courses/CoursesPage.tsx` 班级行添加入口。提供创建、按项或批量发布、结束收取、已交/未交筛选、按页浏览与两种下载。空报告提示「暂无已交报告可下载」。
- [ ] 新建 `src/features/training-reports/StudentReports.test.tsx`、`TeacherReportsPage.test.tsx`，先验证页面可通过正常入口到达，再模拟选图、移动、失败重试及筛选下载。检查选中其他班级后不会沿用上一个班的待交图片或学生详情。

## 6. 执行和验收

后端命令在 api 目录运行，显式使用仓库的测试环境。逐项开发时先运行目标测试确认失败，补齐实现后重跑同一命令，每个通过的功能单元单独提交。

```powershell
docker compose -f compose.test.yaml up -d --wait
uv run --env-file .env.test.example alembic upgrade head
uv run --env-file .env.test.example pytest tests/test_migrations.py
uv run --env-file .env.test.example pytest tests/test_training_report_tasks.py tests/test_training_report_submissions.py tests/test_training_report_exports.py
uv run --env-file .env.test.example pytest
```

- [ ] 在仓库根目录运行 `npx vitest run src/features/training-reports`，再运行 `npm test`，记录类型检查、构建、单测和浏览器冒烟结果。
- [ ] 实际走一遍「教师创建预设并发布 → 手机提交三页 → 更换第二页 → 教师查名单并结束收取 → 下载 ZIP」。用能打开 ZIP 的工具解压，核对四层中文目录、页序、图片方向、报告文字清晰度，并验证关闭后不能再提交。
- [ ] 分别保留测试基线与本次结果，如已有无关测试失败，在交付记录中注明。上线说明列出数据库迁移、后端依赖和前端构建步骤。
