# ==========================================
# STAGE 1: Build the React + Tailwind Frontend
# ==========================================
FROM node:20-alpine AS frontend-builder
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
FROM node:20-alpine AS runner
WORKDIR /app/backend

# Production node settings
ENV NODE_ENV=production
ENV PORT=3000

# Install production dependencies only
COPY backend/package*.json ./
RUN npm ci --only=production

# Copy backend server script
COPY backend/ ./

# Copy compiled static frontend distribution from Stage 1
COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist

# Expose signaling & HTTP listening port
EXPOSE 3000

# Start server
CMD ["node", "server.js"]
