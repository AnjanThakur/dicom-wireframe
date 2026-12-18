FROM python:3.14.2-slim@sha256:1a3c6dbfd2173971abba880c3cc2ec4643690901f6ad6742d0827bae6cefc925 AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /workspace
COPY apps/auth_gateway/requirements.lock /tmp/requirements.lock
RUN pip install --no-cache-dir -r /tmp/requirements.lock && useradd --uid 10001 --no-create-home gateway
COPY apps/auth_gateway/*.py /workspace/apps/auth_gateway/
COPY apps/auth_gateway/migrations /workspace/apps/auth_gateway/migrations
COPY apps/cathlab_demo/assets.py /workspace/apps/cathlab_demo/assets.py
COPY apps/cathlab_demo/dicom_frames.py /workspace/apps/cathlab_demo/dicom_frames.py
COPY apps/cathlab_demo/web /workspace/apps/cathlab_demo/web
COPY apps/cathlab_demo/cine_package/fixtures/oracle_spline_single/frames/frame_0028.png /workspace/apps/cathlab_demo/cine_package/fixtures/oracle_spline_single/frames/frame_0028.png
USER 10001:10001
CMD ["python", "-m", "apps.auth_gateway"]

FROM runtime AS test
USER root
COPY apps/auth_gateway/requirements-test.lock /tmp/requirements-test.lock
RUN pip install --no-cache-dir -r /tmp/requirements-test.lock
COPY apps/auth_gateway/tests /workspace/apps/auth_gateway/tests
USER 10001:10001
CMD ["python", "-m", "pytest", "--assert=plain", "--tb=short", "-q", "-p", "no:cacheprovider", "apps/auth_gateway/tests"]
