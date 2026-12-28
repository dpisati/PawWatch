# ==========================================
# STAGE 1: Build the React + Tailwind Frontend
# ==========================================
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend

# Copy dependencies manifest
COPY frontend/package*.json ./
RUN npm ci

# Copy codebase and compile distribution build
COPY frontend/ ./
RUN npm run build

# ==========================================
# STAGE 2: Build Node.js Backend Server
# ==========================================
FROM node:22-alpine AS runner
LABEL org.opencontainers.image.source="https://github.com/dpisati/PawWatch"
WORKDIR /app/backend

# Production node settings
ENV NODE_ENV=production
ENV PORT=3000

# Install production dependencies only
COPY backend/package*.json ./
RUN npm ci --omit=dev

# Copy backend server script
COPY backend/ ./

# Copy compiled static frontend distribution from Stage 1
COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist

# Expose signaling & HTTP listening port
EXPOSE 3000

# Start server
CMD ["node", "server.js"]
