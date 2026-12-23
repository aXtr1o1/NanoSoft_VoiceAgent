"""
Centralized registry for all external API endpoint paths:
- Complaint (SmartFM /askmeapi)
- Service Provider (B2C /FPC15S3)
"""

COMPLAINT_ENDPOINTS = {
    "login": "/login",
    "get_user_details": "/getUserDetails",
    "complaint_select": "/complaintSelect",
    "request_details": "/requestDetails",
    "create_complaint": "/createComplaint",
    "get_wo_history": "/getWOHistory",
}

B2C_ENDPOINTS = {
    "main": "/FPC15S3/",
    "get_main_service": "/FPC15S3/getMainService",
}


def build_complaint_url(base_url: str, endpoint_key: str) -> str:
    """Build full SmartFM endpoint URL from organization base_url and endpoint key."""
    path = COMPLAINT_ENDPOINTS[endpoint_key]
    return f"{base_url.rstrip('/')}{path}"


def build_b2c_url(base_url: str, endpoint_key: str = "main") -> str:
    """Build full B2C endpoint URL from organization base_url and endpoint key."""
    path = B2C_ENDPOINTS[endpoint_key]
    return f"{base_url.rstrip('/')}{path}"
