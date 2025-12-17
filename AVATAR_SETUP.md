# HeyGen Avatar Setup Guide

## Getting Your Avatar ID

The "default" avatar name doesn't work. You need to use a valid avatar ID from your HeyGen account.

### Option 1: Use Public Avatars

1. Go to [labs.heygen.com/interactive-avatar](https://labs.heygen.com/interactive-avatar)
2. Click "Select Avatar"
3. Choose an avatar and copy its ID
4. Add it to your URL: `http://localhost:8000/?avatarName=YOUR_AVATAR_ID`

### Option 2: Create Your Own Avatar

1. Go to [labs.heygen.com/interactive-avatar](https://labs.heygen.com/interactive-avatar)
2. Click "Create Interactive Avatar" at the bottom
3. Follow the setup process
4. Copy your avatar ID
5. Add it to your URL: `http://localhost:8000/?avatarName=YOUR_AVATAR_ID`

### Option 3: Set Default Avatar ID

You can also modify `web/main.js` and replace `'default'` with your avatar ID:

```javascript
const avatarName = urlParams.get('avatarName') || 'YOUR_AVATAR_ID_HERE';
```

## Example

If your avatar ID is `abc123xyz`, access the app like this:
```
http://localhost:8000/?avatarName=abc123xyz
```

## Troubleshooting

- **400 Error**: Invalid avatar name. Make sure you're using a valid avatar ID from your HeyGen account.
- **Check Active Sessions**: You can only have 3 concurrent sessions with a trial token. Check your active sessions at the HeyGen dashboard.
- **Avatar Not Found**: Make sure the avatar ID is correct and the avatar is available in your account.

