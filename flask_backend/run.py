import os
from dotenv import load_dotenv
from app import create_app
from app.extensions import db
from app.seed import seed_flask_database

load_dotenv()
app = create_app()

if __name__ == "__main__":
    with app.app_context():
        db.create_all()
        seed_flask_database()
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=app.config.get("DEBUG", False))
