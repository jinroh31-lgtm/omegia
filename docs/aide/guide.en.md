# Omegia guide

[PDF version](Omegia-Guide.pdf) · [Français](guide.md)

Omegia turns a PowerPoint presentation into an e-learning module. This guide follows the usual working order: prepare, enrich, check, publish. To get started, take the "First steps with Omegia" course first: it lasts ten minutes and opens from the Help window or from Home.

## Getting started

### What you need

- 64-bit Windows 10 or 11.
- PowerPoint installed on the computer. The web version is not enough.
- Microsoft Edge WebView2, already present on Windows 11 and on most Windows 10 computers.

Omegia works without an account and without a connection.

### Opening Omegia

There are two ways in:

- in PowerPoint, the **Omegia** tab at the end of the ribbon;
- in the Windows Start menu, the **Omegia** application. It opens Home, where you can also create a quiz, an activity, a dialogue, a book or a video without a presentation.

![The Omegia tab in PowerPoint](images/en/ruban.png)

### Creating a first module

1. Open a presentation that is already saved on the computer.
2. In the **Omegia** tab, click **Preview**. The module appears.
3. Close the preview and click **Publish**.
4. Keep the **Folder (HTML5)** destination, then click **Publish**.
5. Click **Launch module** to open it in your browser.

### Where files are kept

| Item | Content |
|---|---|
| `Course.pptx` | Your slides, animations and notes |
| `Course.loriot` (folder) | Quizzes, voice, activities, settings and history |
| `Course - module` (folder) | The published module |

Keep the presentation and its `.loriot` folder in the same place, with the same name. To move a course, use **Project > Export an archive**.

## Setting up the path

### Slide settings

This window shows the whole course in a table. Select one or more rows: the settings on the right apply to all of them.

![Slide settings](images/en/reglages.png)

- **Title in the outline** replaces the slide title in the module outline.
- **Advance mode**: on click, automatic after a delay, or both. **None** makes the learner use a link or a button on the slide.
- **Hidden slide** removes it from the outline and the sequence. A link can still lead to it.
- **Lock navigation until the end** prevents moving on before the slide ends.
- **Destination of "Next"** creates a path that differs from the slide order.

### Module settings

- **Navigation**: *free* lets learners go anywhere. *Limited* moves them step by step, with a way back to what they have seen. *Forward only* requires each slide to be viewed.
- **Resume**: offered, automatic or off when the learner comes back.
- **Completion**: the share of slides to view for the module to be complete.
- **Success**: all scored quizzes passed, or an average to reach. A quiz can serve as a **pre-test**: passing it completes the module.
- Other boxes control thumbnails in the outline, notes shown to learners, playback speed and stepping through animations.

### Path: the course as a diagram

**Path** shows the course as a diagram. Each slide is a block, linked to the next one by a line. You move blocks, change links and insert choices or conditions.

![A path with a choice, a quiz and a condition](images/en/parcours.png)

1. The first time you open it, the diagram follows the current order of your slides.
2. Drag a block from the left. Dropped on a line, it is inserted there.
3. To link two blocks, draw a line from the dot on the right of the first one to the second. Dropped in an empty spot, the line offers to add a block.
4. Click a block to set it up on the right. **Leads to** also lets you choose what comes next from a list.
5. Click **Try it**: the course plays on the right and the block reached is outlined.

The blocks:

- **Learner's choice** asks a question; each answer opens a way.
- **Message** shows a text before moving on.
- **Condition** leads to "Yes" or "No" depending on a quiz score, a slide that was seen or a variable.
- **Points and variables** adds points or keeps a piece of information.
- **At random** draws one way, starting with those that have not been seen.
- **End** stops the path and sends the result. There can be several, passed or failed.
- **Quiz, Activity, Dialogue, Book** create the content and its slide in PowerPoint. A quiz and a dialogue have two exits, "Passed" and "Failed".

Moving a block does not change the slide order in PowerPoint. The diagram applies to the course from your first change; clear **Use this path in the course** to go back to the slide order. With **Keep to the planned path**, learners cannot skip steps from the outline.

In a path, the module is complete when the learner reaches an end. Only the quizzes met count towards the score. The **To review** list points out blocks that nothing leads to and exits that lead nowhere.

With the keyboard: Tab goes from block to block, arrows move it, Enter opens its settings, Delete removes it. Ctrl and the wheel change the zoom.

### Rules: variables and conditions

**Rules** are for courses with several paths: remembering an answer, counting points, showing an object at the right moment.

1. Tick **Use variables and conditions in this course**.
2. In **Variables**, create what the course must remember: a number, a text, or yes or no.
3. In **Rules**, choose an event ("When"), an optional condition ("If") and an action ("Then").
4. Click **Try it** to test the slide and follow the values.

To show a variable, write its name between double braces in a PowerPoint text, for example `{{Score}}`. The **Looks** tab changes the colour or size of an object when it is hovered or clicked.

### Presenters

Create one card per person: name, position, introduction, photo. Then choose who speaks on each slide. The name and photo appear at the top of the player.

### Documents and glossary

**Documents** attaches files and links that learners can open at any time. Files are copied into the project. **Check links** reports pages that no longer exist.

In the same window, the **Glossary** gathers the terms of the course and their definitions. Learners read them in alphabetical order, with a search box from seven terms on.

## Adding a voice

### Writing the script

The script of a slide is the text of its PowerPoint notes. You can also edit it in the **Narration** window: it is written back to PowerPoint when you save.

### Recording your voice

1. Click **Record voice** and choose your microphone. The level should read as correct. **Do a test** records you for four seconds, then plays the result back.
2. Click the start button and speak.
3. Press **Space** to bring in the next animation step, then to move to the next slide. Omegia remembers these moments.
4. Click **Stop and keep**.

The camera can film you at the same time. The video appears beside the slides or in a corner.

### Using a synthetic voice

**Synthetic voice** reads the script with a voice installed in Windows. Nothing is sent over the internet. The pronunciation dictionary corrects acronyms and names. To add a voice, open the Windows settings, **Time & language**, then **Speech**.

### Adjusting the timeline

The timeline shows animations, voice and subtitles. Drag an animation to change its moment. Select a sound to set its volume, fades or noise reduction. You can remove a passage without changing the original recording. A narration already recorded in PowerPoint can be taken over.

### Adding subtitles

Subtitles can be created from the script, or transcribed from the voice with a model that is downloaded once at your request and runs on your computer. Always read the result. WebVTT files can be imported and exported.

## Adding content

A content item takes a whole slide. It goes on a new slide or in place of the current one. **Attach content** links a file created separately.

### Quiz

![The quiz editor](images/en/quiz.png)

1. Go to the slide before the quiz, then click **Quiz**.
2. Add your questions with **+ Question**.
3. In **Results**, set the pass mark and what the learner sees.
4. Click **Try the quiz**, then **Save**.

| Question type | What the learner does |
|---|---|
| Single choice, multiple choice, true or false | Ticks one or more answers |
| Short answer, numeric | Types a word or a number |
| Sequence, matching, sorting | Moves items |
| Fill in the blanks | Types, chooses from a list or places words |
| Hotspots | Clicks the right place |
| Agreement scale, essay | Gives an opinion, unscored |
| Information | Reads a text between two questions |

Questions are arranged in **groups**: a group can draw some of them at random. Each question has its own scoring, attempts, time limit and feedback. **Import a table** adds questions prepared in a spreadsheet; start from the **Table template**. **Export to PDF** creates a paper version.

### Activity

Fourteen templates are available: scrolling page, expanding panels, tabs, flip cards, steps, cycle, annotated image, timeline, gallery, glossary, levels, sort into categories, points game and software simulation. Changing template keeps your text.

- **Scrolling page**: blocks of text, pictures and sounds read one after another, comfortable on a phone. A block counts as read once its end has been on screen.
- **Sort into categories**: give each item its category. At least two categories are needed.
- **Points game**: each question has a theme and a value.
- **Software simulation**: add one screenshot per step, then draw the place to click. You can also ask for a text to type.

### Using a quiz or activity elsewhere

**Export to H5P**, in the quiz or activity window, creates a file that Moodle and other platforms can import and edit. The platform must already have the H5P content types. Omegia lists what has no equivalent: areas on a picture, written answers, scales, points game, simulation. Your scoring is not kept.

If the platform refuses the file, export it again and choose the type **H5P, older platform**.

### Dialogue

A dialogue is a series of scenes. In each one a character speaks and the learner chooses a reply. Drag the dot of a reply to a scene to connect them. Each reply can be worth points, and each ending can be a success or a retry. Characters are drawn in Omegia or made from photos; in that case, get the written consent of the people shown.

### Book

A PDF, a Word document or a presentation becomes a flip book with a table of contents and search. If the document was scanned it only contains pictures: describe the pages for people who cannot see them.

### Video capture

Choose what you want to film: the screen, the camera or both. For each device, Omegia says what it is and warns you when a choice is a problem, such as the Windows infrared camera. **Do a test** checks the microphone and the speakers.

Under the microphone, the computer's sound can be kept or not. When kept, it has its own track while editing: you set its volume without touching your voice. Windows asks for the sound together with the screen: turn on "Share system audio" in its window.

During the capture, the window shrinks to a preview: what is being filmed, the level of your voice and of the computer, the controls. The video does not show it. `Ctrl + Shift + F9` pauses and `Ctrl + Shift + F10` stops. Clicks and shortcuts become editable annotations; the text you type is never recorded.

### Editing the video

The window has four areas: the library on the left, the picture in the middle, the settings of the selected item on the right, the tracks at the bottom. Drag an item from the library to a track or onto the picture, or click it to place it at the playhead.

- **Media**: imported videos, pictures and sounds, and a voice recorded while the picture plays.
- **Texts, marks, effects**: titles, arrows, frames, numbers, spotlight, blur to hide something, zoom.
- **Subtitles**: typed, imported or taken from the voice.

On the timeline, drag a clip to move it, an edge to shorten it, a corner for a fade, the volume line to adjust it. A transition from the effects tab goes on a cut. The `…` menu of a track lets you add, rename, hide or lock it.

To remove a passage, press `S` at its start and at its end, select the piece, then press `Delete`: the rest closes up. Cutting silences finds the gaps and lets you choose which ones to remove. The original capture is never changed.

| Key | Effect |
|---|---|
| `Space` | Play or pause |
| `J`, `K`, `L` | One second back, pause, play faster |
| `←` and `→` | One frame back or forward |
| `Shift` + `←` or `→` | One second |
| `Ctrl` + `←` or `→` | Previous or next cut |
| `Alt` + `←` or `→` | Shift the selected item by one frame |
| `S` | Split |
| `C` and `V` | Razor tool, arrow tool |
| `I` and `O` | Start and end of the passage |
| `Delete` | Remove and close up |
| `Shift + Delete` | Remove and leave the gap |
| `Q` and `W` | Cut what comes before, after |
| `Z`, `G`, `M` | Zoom, freeze frame, marker |
| `Ctrl + D` | Duplicate |
| `+`, `-` and `0` | Timeline zoom, see everything |

The `?` button shows the full list. `Ctrl` + wheel enlarges the timeline or the picture, depending on where the mouse is. **Export** saves a file, or places the video on the slide.

### Web page

Three sources are possible: an address, an HTML file or an embed code. Check the address first: some pages refuse to be shown inside another one and must open in a new window. An online video plays in a module published on a website, not in a module opened from the computer.

### Resources

![The Resources window](images/en/ressources.png)

**Resources** offers more than 1,400 free icons. Search, choose a colour and click: the icon goes into the slide. The **My files** tab finds the pictures and sounds in your own folders, without copying them. Note the source or licence of each file there.

## Checking

### Preview

The preview shows the module as learners will see it. The arrow of the button lets you start from the current slide, choose a few slides, or simulate a tablet or a phone.

Omegia reads the saved file. After a change in PowerPoint, save, then refresh the preview.

**Frame by frame** opens a bar under the preview. Move the cursor, go forward or back one frame (arrow keys), or play in slow motion down to a tenth of the speed. Click steps follow one another and sounds are silent. Click the button again to close the bar.

### Fidelity

This report says how each object is reproduced. **Exact**: identical. **Approximate**: a small difference is possible. **Fallback**: the object is shown as a picture supplied by PowerPoint.

### Check

Omegia looks for oversights: broken link, question without a correct answer, picture without a description, missing subtitles. A **blocking error** prevents publishing. A **warning** does not.

### Accessibility

- **Descriptions**: write in one sentence what each picture shows. Mark pictures that add nothing as decorative.
- **Reading order**: number the objects in the order they must be read. You can listen to the result.
- Then go through your module once with the keyboard only.

![The Reading order window](images/en/ordre-de-lecture.png)

### Player skin

The window shows your real course: every choice appears at once.

- **Theme**: eleven ready-made themes, colours, background picture or pattern, margin, rounded corners and shadow of the slide, font and text size. Omegia reports low contrast and suggests a close colour.
- **Window**: nine starting layouts, title bar, presenter video. You can save your own layout under a name; one slide can have its own.
- **Outline**: left, right, top, bottom, with a button or absent. Thumbnails shown or not, small or large; numbers, ticks, search, progress, width, open or folded at the start.
- **Controls**: bar at the bottom, at the top, floating or fading during playback; Previous and Next on the sides; shape, size and names of the buttons; progress.
- **Logo and screens**: position and size of the logo, links, start screen, end screen.
- **Texts**: the words of the player.

Previous, Next and captions cannot be removed. On a phone, the outline becomes a button again and the bar stays fixed.

### Remarks

**Remarks** gets a module reviewed without a server.

1. Click **Create a review copy** and send the resulting ZIP file.
2. The reviewer extracts it, opens `index.html` and writes remarks with the **Remarks** button of the player.
3. They save their remarks file and send it back to you.
4. Click **Import remarks**. They appear slide by slide; tick **Done** as you go.

The review copy is not protected by your password: send it only to the people concerned.

## Publishing

![The Publish window](images/en/publier.png)

### Choosing the destination

| Destination | When to choose it |
|---|---|
| Folder (HTML5) | Website, USB stick, shared folder |
| SCORM 1.2 | Learning platform, first choice for Moodle |
| SCORM 2004 | Platform that asks for this standard |
| cmi5, xAPI | Platform connected to a learning record store (LRS) |
| AICC | Old platform without SCORM |

For a platform, upload the ZIP file as it is. The simulated platform shows what the module sends in SCORM.

### Putting the module on Moodle

1. Publish as **SCORM 1.2**.
2. In your Moodle course, turn editing on and add a **SCORM package** activity.
3. Upload the ZIP file and save.
4. Open the activity with a student account to check the grade.

### Making the module lighter

**Image size** reduces pictures that are too large. The originals stay untouched in your project. With the **Light** setting, look at screenshots again: small text can become hard to read.

### Putting it online

1. Under **Put online**, click **Add a server**.
2. Copy the details given by your host. Prefer SFTP or FTPS: with plain FTP, the password travels unprotected.
3. Click **Test the connection**. With SFTP, Omegia shows the server fingerprint the first time: compare it with the one from your host.
4. Publish, then click **Place the module**.

The password is kept in the Windows vault. **Prepare an e-mail** opens your mail program with a message containing the module address.

### Creating a Windows executable

After publishing as **Folder (HTML5)**, **Create a Windows executable** puts the module in a single file. It opens with a double-click, without a connection. It is not signed: Windows may ask for confirmation, and many mail services refuse this kind of file. To send it by e-mail, prefer the ZIP or a link.

### Protecting the module

A **password** encrypts all the content. Nobody can recover it: write it down. Opening dates and the list of allowed sites slow access down without preventing it completely.

### Courses in several languages

1. **Translate** exports all the texts to an XLIFF file, read by translation software.
2. With the translated file, Omegia creates a copy of the course in the other language.
3. In **Publish**, tick the languages to bring together. Learners choose theirs at the start.

Recorded voices and text drawn inside pictures still have to be redone.

### Course as video

The whole course is saved to an MP4 file, voice and animations included. Quizzes and activities are shown in their starting state. The window lists what will no longer be interactive.

Once the video is ready, **Put on YouTube** opens the upload page in your browser and shows the file in its folder. The upload uses your own account and does not go through Omegia.

## Getting help from an AI

The assistant is optional and nothing is connected at first. In the AI engine page, choose between a model installed at your place and an online service with your own key. Each page says what will be sent and to whom, before you click.

The assistant can suggest a course outline, questions, a translation, a picture description or an illustration. Read everything again: an AI can be wrong with confidence. Do not send personal data to an online service without the right to do so.

## Saving and sharing

- **Version history** keeps stages of your project. Restore a version in a copy to compare.
- **Export an archive** puts the presentation and its folder in one file. Your colleague opens it with **Import an archive**.
- **Preferences** sets the language, how often work is saved and the publishing folder. Omegia sends no statistics.

## In the module

| Key | Action |
|---|---|
| Right arrow, Page down | Next step or slide |
| Left arrow, Page up | Previous step or slide |
| Shift + arrow | Next or previous slide, skipping steps |
| K, or Shift + Space | Play or pause |
| R | Replay the slide |
| J and L | Back, forward |
| Up and down arrows | Volume |
| P | Outline |
| N | Notes |
| Home, End | First, last slide |

Single-letter shortcuts can be turned off in **Module settings**.

## Troubleshooting

### The Omegia tab does not appear

Close all PowerPoint windows, then open it again. If the tab is still missing, go to **File > Options > Add-ins**, choose **COM Add-ins** at the bottom, click **Go** and tick Omegia. As a last resort, run the installer again.

### The preview shows an old version

Save the presentation, then refresh the preview.

### A slide is not identical

Open **Fidelity**: the object is listed with its slide. An unusual animation can often be replaced by a simple effect.

### My quizzes have disappeared

The `.loriot` folder is no longer beside the presentation, or one of them was renamed. Put them back together. If the presentation was copied, Omegia offers to find the project.

### The module does not send the grade

Check that the quiz is a scored quiz, that the destination is SCORM and that you open it with a student account. The simulated platform shows whether the problem comes from the module or from the platform.

### The microphone or camera does not respond

In the Windows settings, open **Privacy & security**, then allow desktop apps to use the microphone and camera. Close any software already using them.

### Updating Omegia

Open **Help > Updates**. Omegia looks for a new version only when you click **Look for an update**. The downloaded installer is accepted only if it carries the Omegia signature. The previous version stays available if you want to go back.

### Reporting a problem

Describe what you did, with your versions of Windows and PowerPoint, on the project page: github.com/jinroh31-lgtm/omegia. The Omegia log helps to understand an error; a button in the **Help** window opens it. Do not attach a confidential presentation.

## What is new

### Version 1.4.2

- **Capture**: the filmed picture is shown live while recording, with the sound levels.
- **End of the capture**: a file held for a moment by the antivirus or by synchronisation no longer makes the recording fail.
- **Several screens**: the capture window always stays fully visible, even when the screens have different scales.
- **Rescue**: if the window stops responding when you finish, it opens again with the take.

### Version 1.4.1

- **Capture**: the message about the computer's sound names the switch to turn on in the Windows dialog, "Share system audio".

### Version 1.4

- **Editing**: new multitrack window with a library, settings, drag and drop, transitions, fades, volume, keyframes, speed, freeze frame, picture in picture, silence cutting and music that drops under the voice.
- **Capture**: the computer's sound is chosen under the microphone and keeps its own track.
- **Player skin**: outline on any side, with or without thumbnails; eleven themes, nine layouts, background, frame, control bar, links, start and end screens.

### Version 1.3

- **Capture**: sound no longer drops out when the computer is busy, and a voice recorded too low is raised.
- **Playback while editing**: picture and sound stay in step, without stutter, including across cuts.
- **Editing**: playback bar, frame-by-frame stepping, timeline zoom down to the frame, thumbnails, picture zoom and keyboard cutting.
- **Microphone, camera, speakers**: each device is explained, with a four-second test.
- **Omegia tab**: new colour icons.

### Version 1.2

- Path: the course drawn as a diagram, with slides to move and link, choices, conditions, messages, random draws and several ends.
- Trial of the path next to the diagram, with the way followed highlighted.
- Rules on "the learner asks to continue" also apply when clicking the slide or using a keyboard shortcut.

### Version 1.1

- 3D charts drawn in depth and animated: columns, bars, cylinders, cones, pyramids, lines, areas and pies.
- Preview frame by frame and in slow motion.
- Export of quizzes and activities to H5P.
- Signed updates, on request.
- xAPI, SCORM 2004 and AICC tracking corrected after trials on real platforms.

### Version 1.0

- Remarks without a server, free resources, Windows executable, scrolling page, guide and course in English.
