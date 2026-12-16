import json
from datetime import timedelta
from io import BytesIO
from uuid import uuid4

from PIL import Image

from attendance_api.models import ClassGroup, Course, Enrollment, QuickWindow, Student, User
from attendance_api.models.base import utc_now
from attendance_api.models.training_reports import ReportTask
from attendance_api.modules.auth.dependencies import get_current_user
from attendance_api.security.passwords import hash_password

pytest_plugins = ["test_portal"]
ROOT = "/api/v1/quick"
WINDOW = ROOT + "/window"
LOGIN = ROOT + "/login"
CREDS = {"student_number": "001", "name": "Alice"}


def admin_client(portal_context, portal_client):
    db, _, _, _, _ = portal_context
    client, app = portal_client
    admin = User(
        username="admin-test",
        display_name="Admin",
        role="ADMIN",
        password_hash="test",
        must_change_password=False,
    )
    db.add(admin)
    db.commit()
    app.dependency_overrides[get_current_user] = lambda: admin
    return client, app, admin


def quick_login(client, credentials=CREDS):
    result = client.post(LOGIN, json=credentials)
    assert result.status_code == 200, result.text
    assert "refresh_token" not in result.cookies
    return {"Authorization": "Bearer " + result.json()["access_token"]}


def test_admin_gate_expiry_logout_and_disabled_account(portal_context, portal_client):
    db, teacher, student, group, _ = portal_context
    client, app = portal_client
    assert client.get(WINDOW).json() == {"ends_at": None}
    assert client.post(LOGIN, json=CREDS).status_code == 403
    assert client.put(WINDOW, json={"minutes": 30}).status_code == 403
    app.dependency_overrides[get_current_user] = lambda: teacher
    assert client.put(WINDOW, json={"minutes": 30}).status_code == 403
    client, app, _ = admin_client(portal_context, portal_client)
    assert client.put(WINDOW, json={"minutes": 1441}).status_code == 400
    assert client.put(WINDOW, json={"minutes": 30}).json()["ends_at"]
    assert client.post(LOGIN, json={**CREDS, "name": "Wrong"}).status_code == 401
    first = quick_login(client)
    assert client.get(ROOT + "/me", headers=first).json()["username"] == "001"
    assert client.post(ROOT + "/logout", headers=first).status_code == 204
    assert client.get(ROOT + "/me", headers=first).status_code == 401
    second = quick_login(client)
    assert client.put(WINDOW, json={"minutes": 0}).json()["ends_at"] is None
    assert client.get(ROOT + "/student/classes", headers=second).status_code == 401
    client.put(WINDOW, json={"minutes": 5})
    assert client.get(ROOT + "/me", headers=second).status_code == 401
    third = quick_login(client)
    student.status = "DISABLED"
    db.commit()
    assert client.get(ROOT + "/me", headers=third).status_code == 401
    assert client.post(LOGIN, json=CREDS).status_code == 401
    student.status = "ACTIVE"
    db.get(QuickWindow, 1).ends_at = utc_now() - timedelta(seconds=1)
    db.commit()
    assert client.get(WINDOW).json()["ends_at"] is None
    assert client.get(ROOT + "/me", headers=third).status_code == 401
    assert client.post(LOGIN, json=CREDS).status_code == 403


def test_roster_only_login_filters_scores_permissions_and_scope(portal_context, portal_client):
    db, teacher, _, group, other = portal_context
    client, app, _ = admin_client(portal_context, portal_client)
    client.put(WINDOW, json={"minutes": 30})
    group.score_visibility = "DETAILS"
    group.attendance_visible = True
    student = Student(name="新同学", student_number="0009")
    db.add(student)
    db.flush()
    enrollment = Enrollment(student_id=student.id, class_group_id=group.id)
    db.add(enrollment)
    db.commit()
    app.dependency_overrides[get_current_user] = lambda: teacher
    material = dict(title="Chapter", kind="MATERIAL", category="CLASSROOM", class_ids=[group.id])
    item = client.post(
        f"/api/v1/classes/{group.id}/teaching-content",
        data={"payload": json.dumps(material)},
        files={"file": ("notes.pdf", b"notes")},
    ).json()
    app.dependency_overrides.pop(get_current_user)
    headers = quick_login(client, {"name": "新同学", "student_number": "0009"})
    root = ROOT + "/student/classes"
    path = f"{root}/{group.id}"
    classes = client.get(root, headers=headers).json()["items"]
    assert len(classes) == 1
    assert not classes[0]["can_record_scores"]
    assert not classes[0]["can_review_registrations"]
    detail = client.get(path, headers=headers).json()
    assert detail["attendance"] == []
    assert detail["score_visibility"] == "HIDDEN"
    assert detail["score"] is None and detail["details"] is None
    assert client.get(f"{root}/{other.id}", headers=headers).status_code == 404
    for url in ("/api/v1/auth/me", "/api/v1/student/classes", "/api/v1/student/monitor-projects"):
        assert client.get(url, headers=headers).status_code == 401
    assert client.put(WINDOW, json={"minutes": 30}, headers=headers).status_code == 401
    data = client.get(path + "/teaching-content", headers=headers).json()
    assert data["items"][0]["id"] == item["id"]
    file_id = item["attachments"][0]["id"]
    url = f"{path}/teaching-content/{item['id']}/attachment?attachment_id={file_id}"
    assert client.get(url, headers=headers).content == b"notes"
    group.attendance_visible = False
    db.commit()
    assert client.get(path, headers=headers).json()["attendance"] is None
    enrollment.status = "REMOVED"
    db.commit()
    assert client.get(url, headers=headers).status_code == 404
    assert client.get(path, headers=headers).status_code == 404


def test_quick_first_submission_only(portal_context, portal_client):
    db, _, _, group, _ = portal_context
    client, app, _ = admin_client(portal_context, portal_client)
    client.put(WINDOW, json={"minutes": 30})
    app.dependency_overrides.pop(get_current_user)
    headers = quick_login(client)
    task = ReportTask(class_id=group.id, title="实训一", status="OPEN")
    db.add(task)
    db.commit()
    root = f"{ROOT}/student/classes/{group.id}/reports"
    path = f"{root}/{task.id}/submission"
    assert client.get(path, headers=headers).json()["version"] == 0
    image = BytesIO()
    Image.new("RGB", (12, 10), "green").save(image, "PNG")
    files = {"files": ("photo.png", image.getvalue(), "image/png")}

    def upload(version):
        manifest = {"version": version, "pages": [{"file_index": 0}]}
        return client.put(
            path, data={"manifest": json.dumps(manifest)}, headers=headers, files=files
        )

    saved = upload(0)
    assert saved.status_code == 200, saved.text
    assert saved.json()["pages"] == []
    assert client.get(root, headers=headers).json()["items"][0]["page_count"] == 1
    assert client.get(path, headers=headers).status_code == 403
    assert upload(1).status_code == 403
    assert upload(0).status_code == 409


def test_real_admin_and_roster_session_on_mysql(client, db_session):
    suffix = uuid4().hex[:10]
    admin = User(
        username=f"quick-admin-{suffix}",
        display_name="管理员",
        role="ADMIN",
        password_hash=hash_password("test-admin-password"),
        must_change_password=False,
    )
    teacher = User(
        username=f"quick-teacher-{suffix}",
        display_name="教师",
        role="TEACHER",
        password_hash="unused",
        must_change_password=False,
    )
    student = Student(student_number=f"0{suffix}", name="小明")
    db_session.add_all([admin, teacher, student])
    db_session.flush()
    course = Course(owner_teacher_id=teacher.id, name="设计", code=suffix, term="2026")
    db_session.add(course)
    db_session.flush()
    group = ClassGroup(course_id=course.id, name="一班")
    db_session.add(group)
    db_session.flush()
    db_session.add(Enrollment(student_id=student.id, class_group_id=group.id))
    db_session.commit()

    normal = client.post(
        "/api/v1/auth/login", json={"username": admin.username, "password": "test-admin-password"}
    )
    headers = {"Authorization": "Bearer " + normal.json()["access_token"]}
    assert client.put(WINDOW, headers=headers, json={"minutes": 1}).status_code == 200
    quick = quick_login(client, {"student_number": student.student_number, "name": student.name})
    assert client.get(ROOT + "/student/classes", headers=quick).json()["items"][0]["id"] == group.id
    assert client.put(WINDOW, headers=headers, json={"minutes": 0}).status_code == 200
    assert client.get(ROOT + "/me", headers=quick).status_code == 401
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200
