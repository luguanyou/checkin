import json
from io import BytesIO
from uuid import uuid4
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.orm import Session

from attendance_api.db import get_db
from attendance_api.main import create_app
from attendance_api.models import ClassGroup, Course, Enrollment, Student, User
from attendance_api.modules.auth.dependencies import get_current_user

pytest_plugins = ["test_portal"]


@pytest.fixture(params=["sqlite", "mysql"])
def report_context(request):
    if request.param == "sqlite":
        yield request.getfixturevalue("portal_context")
        return

    engine = request.getfixturevalue("engine")
    with engine.connect() as connection, connection.begin() as transaction:
        with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
            suffix = uuid4().hex[:10]
            teacher = User(
                username=f"teacher-{suffix}",
                display_name="老师",
                password_hash="test",
                role="TEACHER",
                must_change_password=False,
            )
            student = Student(student_number=f"test-{suffix}", name="学生")
            db.add_all([teacher, student])
            db.flush()
            user = User(
                username=f"student-{suffix}",
                display_name="学生",
                password_hash="test",
                role="STUDENT",
                student_id=student.id,
                must_change_password=False,
            )
            course = Course(owner_teacher_id=teacher.id, name="Course", code="C", term="2026")
            db.add_all([user, course])
            db.flush()
            group = ClassGroup(course_id=course.id, name="Class")
            other = ClassGroup(course_id=course.id, name="Other")
            db.add_all([group, other])
            db.flush()
            db.add(Enrollment(class_group_id=group.id, student_id=student.id))
            db.commit()
            yield db, teacher, user, group, other
        transaction.rollback()


def png(color):
    with BytesIO() as stream:
        Image.new("RGB", (18, 24), color).save(stream, "PNG")
        return stream.getvalue()


def rotated_jpeg():
    with BytesIO() as stream:
        exif = Image.Exif()
        exif[274] = 6
        Image.new("RGB", (18, 24), "blue").save(stream, "JPEG", exif=exif)
        return stream.getvalue()


def submit(client, url, version, order, images=()):
    manifest = {
        "version": version,
        "pages": [
            {"page_id": page} if isinstance(page, str) else {"file_index": page} for page in order
        ],
    }
    return client.put(
        url,
        data={"manifest": json.dumps(manifest)},
        files=[("files", (f"{i}.png", image, "image/png")) for i, image in enumerate(images)],
    )


def test_report_workflow_from_preset_to_scoring_archive(report_context):
    db, teacher, student, group, other = report_context
    teacher.must_change_password = student.must_change_password = False
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app, base_url="https://testserver")
    db.get(Course, group.course_id).name = "网络服务器配置与管理"
    group.name = "26级计算机网络技术1班"
    alice = db.get(Student, student.student_id)
    alice.student_number, alice.name = "A261301", "学生甲"
    bob = Student(student_number="A261302", name="学生乙")
    missing = Student(student_number="A261303", name="未交学生")
    db.add_all([bob, missing])
    db.flush()
    bob_user = User(
        username="bob",
        display_name="学生乙",
        password_hash="test",
        role="STUDENT",
        student_id=bob.id,
        must_change_password=False,
    )
    db.add_all(
        [
            bob_user,
            Enrollment(class_group_id=group.id, student_id=bob.id),
            Enrollment(class_group_id=group.id, student_id=missing.id),
        ]
    )
    db.commit()

    teacher_url = f"/api/v1/classes/{group.id}/reports"
    student_url = f"/api/v1/student/classes/{group.id}/reports"
    app.dependency_overrides[get_current_user] = lambda: teacher
    preset = client.post(f"{teacher_url}/preset").json()
    assert [task["title"] for task in preset] == ["实训一", "实训二", "实训三", "期末综合实训报告"]
    ids = [task["id"] for task in preset]
    assert [task["id"] for task in client.post(f"{teacher_url}/preset").json()] == ids
    assert client.get(f"{teacher_url}/export.zip").json()["code"] == "NO_REPORTS"
    first, _, _, final = ids
    assert client.post(f"{teacher_url}/publish", json={"task_ids": [first]}).status_code == 200
    app.dependency_overrides[get_current_user] = lambda: student
    assert [task["id"] for task in client.get(student_url).json()["items"]] == [first]
    assert client.get(f"{student_url}/{final}/submission").status_code == 404
    assert client.get(f"/api/v1/student/classes/{other.id}/reports").status_code == 404
    assert client.get(f"{teacher_url}/export.zip").status_code == 403

    first_submission = f"{student_url}/{first}/submission"
    initial = submit(client, first_submission, 0, [0, 1], [png("red"), rotated_jpeg()])
    assert initial.status_code == 200, initial.text
    original = initial.json()
    old_first, old_second = [page["id"] for page in original["pages"]]
    failed = submit(client, first_submission, 1, [old_first, 0], [b"broken image"])
    assert failed.status_code == 400
    assert client.get(first_submission).json() == original
    updated = submit(client, first_submission, 1, [old_second, 0], [png("white")])
    assert updated.status_code == 200, updated.text
    assert updated.json()["version"] == 2
    assert submit(client, first_submission, 1, [old_second]).status_code == 409
    assert client.get(f"{student_url}/{first}/pages/{old_first}").status_code == 404

    app.dependency_overrides[get_current_user] = lambda: bob_user
    assert client.get(f"{student_url}/{first}/pages/{old_second}").status_code == 404
    assert submit(client, first_submission, 0, [old_second]).status_code == 400
    assert submit(client, first_submission, 0, [0], [png("red")]).status_code == 200
    app.dependency_overrides[get_current_user] = lambda: teacher
    counts = client.get(f"{teacher_url}/{first}/roster").json()
    assert (counts["total"], counts["submitted"], counts["missing"]) == (3, 2, 1)
    assert counts["items"][0]["pages"] == updated.json()["pages"]
    response = client.get(f"{teacher_url}/{first}/pages/{old_second}")
    assert response.headers["content-type"] == "image/jpeg"
    assert client.post(f"{teacher_url}/publish", json={"task_ids": [final]}).status_code == 200
    assert client.post(f"{teacher_url}/{first}/close").status_code == 200

    app.dependency_overrides[get_current_user] = lambda: student
    assert submit(client, first_submission, 2, [old_second]).status_code == 409
    assert (
        submit(client, f"{student_url}/{final}/submission", 0, [0], [png("white")]).status_code
        == 200
    )
    app.dependency_overrides[get_current_user] = lambda: teacher
    base = "网络服务器配置与管理/26级计算机网络技术1班"
    alice = f"{base}/A261301_学生甲"
    bob = f"{base}/A261302_学生乙"
    first_paths = {f"{alice}/实训一/01.jpg", f"{alice}/实训一/02.jpg", f"{bob}/实训一/01.jpg"}
    for suffix, expected in [
        ("", first_paths | {f"{alice}/期末综合实训报告/01.jpg"}),
        (f"?task_id={first}", first_paths),
    ]:
        response = client.get(f"{teacher_url}/export.zip{suffix}")
        assert response.status_code == 200, response.text
        assert response.headers["content-type"] == "application/zip"
        with ZipFile(BytesIO(response.content)) as archive:
            assert set(archive.namelist()) == expected
            with Image.open(archive.open(f"{alice}/实训一/01.jpg")) as page:
                assert page.format == "JPEG"
                assert page.size == (24, 18)
                red, green, blue = page.getpixel((0, 0))
                assert red < 15 and green < 15 and blue > 240
