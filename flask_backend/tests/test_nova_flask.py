import base64
import os
import pytest
from app import create_app
from app.extensions import db
from app.models import InventoryMovement, Product, ProductVariant
from app.seed import seed_flask_database


@pytest.fixture()
def client():
    app = create_app("config.TestingConfig")
    with app.app_context():
        db.create_all()
        seed_flask_database()
        with app.test_client() as test_client:
            yield test_client, app
        db.session.remove()
        db.drop_all()


def test_rbac_blocks_customer_and_allows_admin(client):
    test_client, _ = client
    assert test_client.get("/api/admin/overview").status_code == 401

    reg = test_client.post(
        "/api/auth/register",
        json={"email": "client@example.com", "password": "Password123!", "fullName": "Client User"},
    )
    assert reg.status_code == 201
    assert test_client.get("/api/admin/overview").status_code == 403

    boot = test_client.post(
        "/api/auth/admin-bootstrap",
        json={"email": "admin@nova-atelier.com", "password": "AdminPassword123!", "fullName": "Admin User"},
    )
    assert boot.status_code == 201
    csrf = boot.get_json()["csrfToken"]
    assert test_client.get("/api/admin/overview").status_code == 200
    assert test_client.post("/api/auth/admin-bootstrap", json={"email": "x@x.com", "password": "Password123!", "fullName": "X"}).status_code == 409
    assert csrf


def test_cart_checkout_stock_locking_and_cancellation(client):
    test_client, app = client
    assert test_client.get("/api/products/invalid-slug-does-not-exist").status_code == 404

    reg = test_client.post(
        "/api/auth/register",
        json={"email": "shopper@example.com", "password": "Password123!", "fullName": "Shopper"},
    )
    csrf = reg.get_json()["csrfToken"]

    with app.app_context():
        variant = ProductVariant.query.filter_by(sku="NVA-COAT-CAM-S").first()
        variant_id = variant.id
        initial_stock = variant.stock_quantity

    # Over-stock request fails
    bad = test_client.post(
        "/api/cart/items",
        headers={"X-CSRF-Token": csrf},
        json={"variantId": variant_id, "quantity": initial_stock + 5},
    )
    assert bad.status_code == 400

    # Valid add
    good = test_client.post(
        "/api/cart/items",
        headers={"X-CSRF-Token": csrf},
        json={"variantId": variant_id, "quantity": 1},
    )
    assert good.status_code == 201
    assert "basePriceCents" in good.get_json()["items"][0]

    # Declined payment preserves bag, stock, and creates zero InventoryMovement deductions
    declined = test_client.post(
        "/api/checkout",
        headers={"X-CSRF-Token": csrf},
        json={
            "shippingAddress": {"line1": "10 Mercer St", "city": "New York", "postalCode": "10013"},
            "simulatedOutcome": "declined",
        },
    )
    assert declined.status_code == 402
    with app.app_context():
        assert db.session.get(ProductVariant, variant_id).stock_quantity == initial_stock
        assert InventoryMovement.query.filter_by(variant_id=variant_id).count() == 0

    # Approved payment deducts stock, applies coupon, and records negative InventoryMovement
    approved = test_client.post(
        "/api/checkout",
        headers={"X-CSRF-Token": csrf},
        json={
            "shippingAddress": {"line1": "10 Mercer St", "city": "New York", "postalCode": "10013"},
            "couponCode": "NOVA15",
            "simulatedOutcome": "approved",
        },
    )
    assert approved.status_code == 201
    order_number = approved.get_json()["order"]["order_number"]

    with app.app_context():
        assert db.session.get(ProductVariant, variant_id).stock_quantity == initial_stock - 1
        placed = InventoryMovement.query.filter_by(variant_id=variant_id, reference_id=order_number).first()
        assert placed is not None and placed.delta == -1 and placed.reason == "order_placed"

    # Cancel restores stock and records positive InventoryMovement
    cancel = test_client.post(
        f"/api/orders/{order_number}/cancel",
        headers={"X-CSRF-Token": csrf},
    )
    assert cancel.status_code == 200
    with app.app_context():
        assert db.session.get(ProductVariant, variant_id).stock_quantity == initial_stock
        restored = InventoryMovement.query.filter_by(variant_id=variant_id, reason="order_cancelled").first()
        assert restored is not None and restored.delta == 1


def test_admin_image_url_upload_and_spa_fallback(client):
    test_client, app = client
    boot = test_client.post(
        "/api/auth/admin-bootstrap",
        json={"email": "admin@nova-atelier.com", "password": "AdminPassword123!", "fullName": "Admin User"},
    )
    csrf = boot.get_json()["csrfToken"]

    with app.app_context():
        prod_id = Product.query.first().id

    bad_svg = test_client.post(
        "/api/admin/uploads/image",
        headers={"X-CSRF-Token": csrf},
        json={"filename": "bad.svg", "mimeType": "image/svg+xml", "dataBase64": base64.b64encode(b"<svg/>").decode()},
    )
    assert bad_svg.status_code == 400

    png_bytes = bytes.fromhex(
        "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63f8cfc000000301010018dd8d5b0000000049454e44ae426082"
    )
    good_upload = test_client.post(
        "/api/admin/uploads/image",
        headers={"X-CSRF-Token": csrf},
        json={"filename": "atelier.png", "mimeType": "image/png", "dataBase64": base64.b64encode(png_bytes).decode()},
    )
    assert good_upload.status_code == 201
    uploaded_url = good_upload.get_json()["imageUrl"]
    assert uploaded_url.startswith("data:image/png;base64,")

    bad_url = test_client.post(
        f"/api/admin/products/{prod_id}/images",
        headers={"X-CSRF-Token": csrf},
        json={"imageUrl": "javascript:alert(1)"},
    )
    assert bad_url.status_code == 400

    good_https = test_client.post(
        f"/api/admin/products/{prod_id}/images",
        headers={"X-CSRF-Token": csrf},
        json={"imageUrl": "https://cdn.nova-atelier.example/coat.jpg", "altText": "Coat", "isPrimary": True},
    )
    assert good_https.status_code == 201

    # API 404s remain JSON
    api_404 = test_client.get("/api/nonexistent-endpoint")
    assert api_404.status_code == 404
    assert api_404.is_json

    # If dist/index.html is built, SPA routes return HTML 200
    dist_index = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "dist", "index.html"))
    if os.path.isfile(dist_index):
        for spa_path in ("/shop", "/product/invalid-slug", "/account", "/admin"):
            resp = test_client.get(spa_path)
            assert resp.status_code == 200
            assert b"<html" in resp.data.lower()
