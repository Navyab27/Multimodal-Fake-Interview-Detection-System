"""
services/playwright_apply_service.py

Simulated Playwright automation for AutoApply.
Navigates to the job listing, waits briefly, and logs the outcome to Firestore.
"""
import asyncio
import logging
import time
import uuid
from datetime import datetime
from typing import Optional

from playwright.async_api import async_playwright, TimeoutError as PlaywrightTimeoutError

from services.firebase_service import save_application

logger = logging.getLogger(__name__)

async def start_auto_apply(
    user_id: str, 
    session_id: str, 
    company: str, 
    role: str, 
    link: str, 
    profile: Optional[dict] = None
) -> dict:
    """
    Simulates an auto-apply using Playwright.
    Logs the application attempt in Firestore.
    """
    app_id = str(uuid.uuid4())
    
    # 1. Log as Pending
    app_record = {
        "id": app_id,
        "company": company,
        "role": role,
        "link": link,
        "status": "Pending",
        "timestamp": datetime.utcnow().isoformat(),
        "source": "AutoApply Engine"
    }
    await save_application(user_id, app_record)
    logger.info(f"AutoApply started for {company} - {role} (Pending)")

    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            context = await browser.new_context(
                user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
            )
            page = await context.new_page()
            
            # Simulated delay and navigation
            logger.info(f"Navigating to {link} for {company}...")
            try:
                await page.goto(link, wait_until="domcontentloaded", timeout=15000)
            except PlaywrightTimeoutError:
                logger.warning(f"Timeout navigating to {link}, but continuing simulation.")

            # Simulate interaction (filling out forms, clicking apply)
            # In a real scenario, this would use page.locator().fill() and page.click()
            await asyncio.sleep(4) 
            
            # Log as Applied
            app_record["status"] = "Applied"
            app_record["timestamp"] = datetime.utcnow().isoformat()
            await save_application(user_id, app_record)
            logger.info(f"AutoApply SUCCESS for {company} - {role}")
            
            await browser.close()
            return app_record

    except Exception as e:
        logger.error(f"AutoApply FAILED for {company}: {e}")
        app_record["status"] = "Failed"
        app_record["timestamp"] = datetime.utcnow().isoformat()
        app_record["error"] = str(e)
        await save_application(user_id, app_record)
        return app_record
