# ⚠️ CRITICAL: Video Avatar ID vs Interactive Avatar ID

## The Problem

You're using: `0778adb6b6ee4c238a0de157ab78fce7`

**This is a VIDEO AVATAR ID, not an Interactive Avatar ID!**

The HeyGen Streaming API **ONLY works with Interactive Avatars**, which are completely different from regular video avatars.

## How to Get the CORRECT Interactive Avatar ID

### Step-by-Step Instructions:

1. **Go to the Interactive Avatar Platform:**
   - Open: **https://labs.heygen.com/interactive-avatar**
   - This is DIFFERENT from the main HeyGen platform

2. **Option A: Use a Public Interactive Avatar (Easiest)**
   - Click the **"Select Avatar"** button
   - You'll see a list of available Interactive Avatars
   - Click on any avatar
   - The avatar ID will be visible in:
     - The URL (look for a long ID in the URL)
     - Or in the avatar details panel
   - Copy that ID (it will be different from your video avatar ID)

3. **Option B: Create Your Own Interactive Avatar**
   - On the same page, scroll down
   - Click **"Create Interactive Avatar"**
   - Follow the wizard:
     - Upload a photo or select from templates
     - Configure voice settings
     - Set up other options
   - Once created, you'll see the Interactive Avatar ID
   - Copy that ID

4. **Verify It's an Interactive Avatar:**
   - The ID should be visible on the Interactive Avatar page
   - It's usually a long alphanumeric string (32+ characters)
   - It's DIFFERENT from video avatar IDs

## Update Your Code

Once you have the correct Interactive Avatar ID:

### Quick Test (URL Parameter):
```
http://localhost:8000/?avatarName=YOUR_INTERACTIVE_AVATAR_ID
```

### Permanent Fix:
Edit `web/main.js` line 66:
```javascript
const avatarName = urlParams.get('avatarName') || 'YOUR_INTERACTIVE_AVATAR_ID_HERE';
```

## Key Differences

| Type | Where to Get | Works with Streaming API? |
|------|--------------|---------------------------|
| **Video Avatar ID** | Main HeyGen platform | ❌ NO |
| **Interactive Avatar ID** | labs.heygen.com/interactive-avatar | ✅ YES |

## Still Having Issues?

1. Make sure you're on **labs.heygen.com/interactive-avatar** (not the main platform)
2. The avatar must be created/selected specifically for Interactive Avatar feature
3. Your API key must have access to Interactive Avatar features
4. Try creating a brand new Interactive Avatar if existing ones don't work

## Need Help Finding the ID?

When you're on the Interactive Avatar page:
- Look in the browser's developer console (F12)
- Check the network requests when selecting an avatar
- The ID might be in the page source or API responses
- Some avatars show the ID in their details panel

