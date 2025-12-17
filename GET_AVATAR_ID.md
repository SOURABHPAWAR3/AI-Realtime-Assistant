# How to Get Your Interactive Avatar ID

## The Error
Your current avatar ID `0778adb6b6ee4c238a0de157ab78fce7` is either:
- Not an Interactive Avatar (might be a regular video avatar)
- Not found in your account
- Not accessible with your API key

## Solution: Get a Valid Interactive Avatar ID

### Option 1: Use a Public Interactive Avatar

1. Go to: **https://labs.heygen.com/interactive-avatar**
2. Click **"Select Avatar"** button
3. Browse the available Interactive Avatars
4. Click on an avatar you want to use
5. The avatar ID will be shown in the URL or in the avatar details
6. Copy the avatar ID (it will look like: `abc123def456...`)

### Option 2: Create Your Own Interactive Avatar

1. Go to: **https://labs.heygen.com/interactive-avatar**
2. Scroll down and click **"Create Interactive Avatar"**
3. Follow the setup wizard:
   - Upload or select a photo
   - Choose voice settings
   - Configure other options
4. Once created, the avatar ID will be displayed
5. Copy the avatar ID

### Option 3: Find Your Existing Interactive Avatars

1. Go to: **https://labs.heygen.com/interactive-avatar**
2. Check the list of your created avatars
3. Make sure they are marked as "Interactive Avatar" (not regular video avatars)
4. Click on one to see its ID

## Update the Code

Once you have the correct Interactive Avatar ID:

1. **Option A - URL Parameter (Temporary):**
   ```
   http://localhost:8000/?avatarName=YOUR_NEW_AVATAR_ID
   ```

2. **Option B - Update Code (Permanent):**
   - Open `web/main.js`
   - Find line 66: `const avatarName = urlParams.get('avatarName') || '0778adb6b6ee4c238a0de157ab78fce7';`
   - Replace `'0778adb6b6ee4c238a0de157ab78fce7'` with your new avatar ID

## Important Notes

- **Interactive Avatar vs Regular Avatar**: The Streaming API ONLY works with Interactive Avatars
- Regular video avatars (from the main HeyGen platform) will NOT work
- You must use avatars created specifically for Interactive Avatar feature
- The avatar ID format is typically a long alphanumeric string (32+ characters)

## Verify Your Avatar

After updating, refresh your browser. You should see:
- ✅ Token received
- ✅ Avatar session created
- ✅ Stream ready
- Video of your avatar appearing

If you still get errors, double-check:
- The avatar ID is correct (no extra spaces)
- It's an Interactive Avatar (not a regular video avatar)
- Your API key has access to it

