import os
from flask import Flask, Response, jsonify, make_response, request, send_from_directory
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError, OperationalError
from werkzeug.middleware.proxy_fix import ProxyFix
from .extensions import db, migrate
from .routes.admin import admin_bp
from .routes.auth import auth_bp
from .routes.cart import cart_bp
from .routes.catalog import catalog_bp
from .routes.orders import orders_bp
from .security import apply_cors_headers, load_session_into_g, verify_csrf_for_mutations
from .seed import seed_flask_database

FAVICON_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
    '<rect width="64" height="64" fill="#111111"/>'
    '<text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" '
    'fill="#ffffff" font-family="Georgia,serif" font-size="38" letter-spacing="2">N</text>'
    "</svg>"
)


def _ensure_sqlite_directory(db_uri: str) -> None:
    if db_uri.startswith("sqlite:///") and ":memory:" not in db_uri:
        db_file = db_uri.replace("sqlite:///", "", 1)
        parent = os.path.dirname(db_file)
        if parent:
            os.makedirs(parent, exist_ok=True)


def _ensure_additive_auth_columns(inspector) -> None:
    user_cols = {col["name"] for col in inspector.get_columns("users")}
    session_cols = {col["name"] for col in inspector.get_columns("sessions")}
    if "email_verified" not in user_cols:
        db.session.execute(
            text("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0")
        )
        db.session.execute(
            text("UPDATE users SET email_verified = 1 WHERE email_verified = 0")
        )
    if "email_verified_at" not in user_cols:
        db.session.execute(text("ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMP"))
    if "remember_me" not in session_cols:
        db.session.execute(
            text("ALTER TABLE sessions ADD COLUMN remember_me INTEGER NOT NULL DEFAULT 0")
        )
    db.session.commit()


def _initialize_database_if_needed(app: Flask) -> None:
    if app.config.get("TESTING") or not app.config.get("AUTO_INIT_DB", True):
        return
    with app.app_context():
        try:
            inspector = inspect(db.engine)
            existing_tables = set(inspector.get_table_names())
            required_tables = {
                "users",
                "sessions",
                "categories",
                "products",
                "email_verification_tokens",
                "auth_rate_limits",
            }
            if not required_tables.issubset(existing_tables):
                db.create_all()
                inspector = inspect(db.engine)
            _ensure_additive_auth_columns(inspector)
            seed_flask_database()
        except (IntegrityError, OperationalError):
            # Safe fallback when multiple Gunicorn workers initialize concurrently
            db.session.rollback()


def create_app(config_object: str | None = None) -> Flask:
    dist_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "dist"))
    app = Flask(
        __name__,
        static_folder=dist_dir if os.path.isdir(dist_dir) else None,
        static_url_path="",
    )

    cfg = config_object or os.environ.get("FLASK_CONFIG") or "config.DevelopmentConfig"
    app.config.from_object(cfg)

    # Trust reverse proxy headers (Render, Railway, Fly.io, Cloud Run)
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)

    _ensure_sqlite_directory(app.config["SQLALCHEMY_DATABASE_URI"])

    db.init_app(app)
    migrate.init_app(app, db)

    @app.before_request
    def _before():
        if request.method == "OPTIONS" and request.path.startswith("/api"):
            return apply_cors_headers(make_response("", 204))
        load_session_into_g()
        return verify_csrf_for_mutations()

    @app.after_request
    def _security_headers(resp):
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        resp.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        return apply_cors_headers(resp)

    @app.get("/api/health")
    def health():
        uri = app.config.get("SQLALCHEMY_DATABASE_URI", "")
        db_kind = "postgresql" if "postgresql" in uri else "sqlite"
        return jsonify({"status": "ok", "runtime": "python-flask", "database": db_kind})

    app.register_blueprint(auth_bp)
    app.register_blueprint(catalog_bp)
    app.register_blueprint(cart_bp)
    app.register_blueprint(orders_bp)
    app.register_blueprint(admin_bp)

    @app.get("/favicon.ico")
    def favicon():
        ico_path = os.path.join(dist_dir, "favicon.ico")
        if os.path.isfile(ico_path):
            return send_from_directory(dist_dir, "favicon.ico")
        resp = Response(FAVICON_SVG, mimetype="image/svg+xml")
        resp.headers["Cache-Control"] = "public, max-age=86400"
        return resp

    def _serve_spa_index():
        index_path = os.path.join(dist_dir, "index.html")
        if os.path.isfile(index_path):
            resp = send_from_directory(dist_dir, "index.html")
            resp.headers["Cache-Control"] = "no-cache"
            return resp
        return jsonify(
            {
                "service": "NOVA E-Commerce API",
                "status": "ok",
                "notice": "Frontend bundle dist/index.html not built yet. Run `npm run build`.",
            }
        )

    @app.get("/")
    def serve_root():
        return _serve_spa_index()

    @app.get("/<path:path>")
    def serve_spa(path: str):
        if path == "api" or path.startswith("api/"):
            return jsonify({"error": "API endpoint not found."}), 404
        if os.path.isdir(dist_dir):
            candidate = os.path.abspath(os.path.join(dist_dir, path))
            if os.path.commonpath([dist_dir, candidate]) == dist_dir and os.path.isfile(candidate):
                return send_from_directory(dist_dir, path)
            index_path = os.path.join(dist_dir, "index.html")
            if os.path.isfile(index_path):
                resp = send_from_directory(dist_dir, "index.html")
                resp.headers["Cache-Control"] = "no-cache"
                return resp
        return jsonify({"error": "Resource not found."}), 404

    @app.errorhandler(404)
    def not_found(_err):
        if request.path == "/api" or request.path.startswith("/api/"):
            return jsonify({"error": "API endpoint not found."}), 404
        index_path = os.path.join(dist_dir, "index.html")
        if os.path.isfile(index_path):
            resp = send_from_directory(dist_dir, "index.html")
            resp.headers["Cache-Control"] = "no-cache"
            return resp
        return jsonify({"error": "Resource not found."}), 404

    @app.errorhandler(405)
    def method_not_allowed(_err):
        if request.path == "/api" or request.path.startswith("/api/"):
            return jsonify({"error": "Method not allowed for this API endpoint."}), 405
        return jsonify({"error": "Method not allowed."}), 405

    @app.errorhandler(500)
    def server_error(_err):
        return jsonify({"error": "An unexpected server error occurred."}), 500

    _initialize_database_if_needed(app)

    return app
